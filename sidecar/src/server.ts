// HTTP server. Speaks JSON-RPC (the MCP wire protocol) and forwards to upstream
// after gating tool calls.
//
// Inbound: POST / with a JSON-RPC body. Bearer token in Authorization header.
//   - method = "tools/call" → gate via /v1/entitlement, forward, then meter
//   - method = anything else → forward as-is (initialize, tools/list, etc.)
//
// We pass the Authorization header to upstream untouched — the upstream may use it
// for its own purposes.

import {
  configure,
  getDefaultClient,
  PaymentRequired,
  QuotaExceeded,
  AuthenticationRequired,
  PlatformUnavailable,
} from '@tollwicket/sdk';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { SidecarConfig } from './config.js';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number;
  method: string;
  params?: { name?: string; arguments?: Record<string, unknown> } & Record<string, unknown>;
}

const TOOL_CALL_METHOD = 'tools/call';
const MAX_BODY_BYTES = 1 * 1024 * 1024; // 1 MiB — JSON-RPC bodies are tiny
const MAX_UPSTREAM_BYTES = 4 * 1024 * 1024; // 4 MiB — generous ceiling for tool outputs

export function startServer(config: SidecarConfig): void {
  configure({
    apiUrl: config.tollwicket_api_url,
    serverId: config.server_id,
  });
  const client = getDefaultClient();

  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') {
      respond(res, 405, { error: 'method_not_allowed' });
      return;
    }

    const auth = req.headers.authorization ?? '';
    const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1];

    // Reject oversized bodies up front via Content-Length when the client sets it.
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      respond(res, 413, { error: 'payload_too_large' });
      return;
    }

    let body: JsonRpcRequest;
    try {
      body = JSON.parse(await readBody(req)) as JsonRpcRequest;
    } catch (err) {
      if (err instanceof PayloadTooLarge) {
        respond(res, 413, { error: 'payload_too_large' });
        return;
      }
      respond(res, 400, { error: 'invalid_json' });
      return;
    }

    // Pass-through anything that's not a tool call
    if (body.method !== TOOL_CALL_METHOD) {
      await forwardToUpstream(config.upstream, body, auth, res);
      return;
    }

    const toolName = body.params?.name;
    if (typeof toolName !== 'string') {
      respondJsonRpc(res, body.id, {
        code: -32602,
        message: 'tools/call missing params.name',
      });
      return;
    }

    // Look up gate config
    const toolCfg = config.tools[toolName] ?? config.default_tool;
    if (!toolCfg) {
      // Tool isn't gated — forward as-is.
      await forwardToUpstream(config.upstream, body, auth, res);
      return;
    }

    if (!bearer) {
      respondJsonRpc(res, body.id, {
        code: -32003,
        message: 'No bearer token. The MCP client must complete the OAuth flow.',
      });
      return;
    }

    const priceCents = toolCfg.price_per_call * 100;
    try {
      const ent = await client.checkEntitlement({
        token: bearer,
        toolName,
        priceCents,
      });
      if (!ent.allowed) {
        respondJsonRpc(res, body.id, {
          code: ent.reason === 'quota_exceeded' ? -32002 : -32001,
          message: deniedMessage(ent.reason),
          data: { tool: toolName, checkoutUrl: ent.checkoutUrl },
        });
        return;
      }
    } catch (err) {
      if (err instanceof AuthenticationRequired) {
        respondJsonRpc(res, body.id, {
          code: err.mcpErrorCode,
          message: err.message,
        });
        return;
      }
      if (err instanceof PaymentRequired || err instanceof QuotaExceeded) {
        respondJsonRpc(res, body.id, {
          code: err.mcpErrorCode,
          message: err.message,
          data: err.data,
        });
        return;
      }
      if (err instanceof PlatformUnavailable) {
        // Fail-closed by default. Authors can enable fail-open via env if they want.
        respondJsonRpc(res, body.id, {
          code: -32004,
          message: `Tollwicket platform unavailable: ${err.message}`,
        });
        return;
      }
      respondJsonRpc(res, body.id, {
        code: -32603,
        message: `Unexpected error: ${(err as Error).message}`,
      });
      return;
    }

    // Allowed — forward to upstream and capture response, then meter on success.
    const upstreamResp = await forwardToUpstream(
      config.upstream,
      body,
      auth,
      res,
      { returnResponseSummary: true },
    );

    if (upstreamResp.ok) {
      void client
        .recordMeter({
          token: bearer,
          toolName,
          priceCents,
          requestId: cryptoRandomId(),
        })
        .catch((err) => {
          // eslint-disable-next-line no-console
          console.error(`[sidecar] meter failed for ${toolName}:`, err);
        });
    }
  });

  server.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(
      `[sidecar] listening on :${config.port} → upstream ${config.upstream}\n` +
        `          gating ${Object.keys(config.tools).length} tool(s)` +
        (config.default_tool ? ' + default for everything else' : ''),
    );
  });
}

// ---------------------------------------------------------------------------

class PayloadTooLarge extends Error {}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      req.destroy();
      throw new PayloadTooLarge();
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function respond(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function respondJsonRpc(
  res: ServerResponse,
  id: string | number | undefined,
  error: { code: number; message: string; data?: unknown },
): void {
  respond(res, 200, { jsonrpc: '2.0', id: id ?? null, error });
}

interface ForwardOpts {
  returnResponseSummary?: boolean;
}

async function forwardToUpstream(
  upstream: string,
  body: JsonRpcRequest,
  authHeader: string,
  res: ServerResponse,
  opts: ForwardOpts = {},
): Promise<{ ok: boolean }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (authHeader) headers.authorization = authHeader;

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(upstream, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  } catch (err) {
    respondJsonRpc(res, body.id, {
      code: -32603,
      message: `Upstream unreachable: ${(err as Error).message}`,
    });
    return { ok: false };
  }

  // Reject upstream responses that advertise an oversized body without reading.
  const upstreamLen = Number(upstreamRes.headers.get('content-length'));
  if (Number.isFinite(upstreamLen) && upstreamLen > MAX_UPSTREAM_BYTES) {
    respond(res, 502, { error: 'upstream_response_too_large' });
    return { ok: false };
  }

  let text: string;
  try {
    text = await readBoundedResponse(upstreamRes);
  } catch (err) {
    if (err instanceof PayloadTooLarge) {
      respond(res, 502, { error: 'upstream_response_too_large' });
      return { ok: false };
    }
    respondJsonRpc(res, body.id, {
      code: -32603,
      message: `Upstream read failed: ${(err as Error).message}`,
    });
    return { ok: false };
  }

  res.writeHead(upstreamRes.status, {
    'content-type': upstreamRes.headers.get('content-type') ?? 'application/json',
  });
  res.end(text);

  void opts.returnResponseSummary;
  return { ok: upstreamRes.ok };
}

async function readBoundedResponse(resp: Response): Promise<string> {
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_UPSTREAM_BYTES) {
          await reader.cancel();
          throw new PayloadTooLarge();
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

function deniedMessage(reason: string | undefined): string {
  if (reason === 'quota_exceeded') return 'Quota exceeded for this tool. Upgrade for more.';
  if (reason === 'past_due') return 'Subscription is past due. Update payment to continue.';
  return 'This tool requires a subscription. Open the checkout URL to subscribe.';
}

function cryptoRandomId(): string {
  // Request IDs are the idempotency key for billing — they must be unpredictable.
  // Refuse to start if the runtime can't provide a CSPRNG-backed UUID.
  if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') {
    throw new Error('crypto.randomUUID unavailable — refusing to generate billing request IDs');
  }
  return crypto.randomUUID();
}
