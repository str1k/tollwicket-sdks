// Bearer token extraction. We try a sequence of common shapes so the wrapper works
// across the official @modelcontextprotocol/sdk, fastmcp, and ad-hoc transports.
//
// Order:
//  1. Explicit `_token` arg passed by the caller (test convenience)
//  2. AsyncLocalStorage / module-level token (set by an upstream middleware)
//  3. The MCP context object (Context | { request | meta | headers })
//  4. process.env.MCP_BILLING_TEST_BEARER (testing only)

import { AsyncLocalStorage } from 'node:async_hooks';
import { AuthenticationRequired } from './errors.js';

// An upstream middleware (e.g., a transport adapter) can set the token via this
// AsyncLocalStorage so tools don't need a special parameter.
export const tokenStore = new AsyncLocalStorage<string>();

interface MaybeContext {
  request?: { headers?: HeadersLike };
  requestContext?: { request?: { headers?: HeadersLike } };
  headers?: HeadersLike;
  meta?: { authorization?: string; bearer?: string };
}
type HeadersLike =
  | Headers
  | Record<string, string | string[] | undefined>
  | { get?: (k: string) => string | null };

/**
 * Extract bearer from any of the supported sources. Throws AuthenticationRequired
 * if no token is found.
 */
export function extractBearer(opts: { ctx?: unknown; token?: string }): string {
  // 1. explicit
  if (opts.token) return opts.token;

  // 2. AsyncLocalStorage (set by middleware)
  const stored = tokenStore.getStore();
  if (stored) return stored;

  // 3. context object
  const fromCtx = bearerFromContext(opts.ctx);
  if (fromCtx) return fromCtx;

  // 4. test override
  const test = process.env.MCP_BILLING_TEST_BEARER;
  if (test) return test;

  throw new AuthenticationRequired(
    'No bearer token in request — the MCP client must complete the OAuth flow.',
  );
}

function bearerFromContext(ctx: unknown): string | null {
  if (!ctx || typeof ctx !== 'object') return null;
  const c = ctx as MaybeContext;

  // Try ctx.request.headers
  const direct =
    c.request?.headers ??
    c.requestContext?.request?.headers ??
    c.headers ??
    null;
  if (direct) {
    const auth = readHeader(direct, 'authorization');
    const bearer = parseBearer(auth);
    if (bearer) return bearer;
  }

  // Try ctx.meta (some implementations stash custom data here)
  if (c.meta) {
    if (typeof c.meta.bearer === 'string') return c.meta.bearer;
    const bearer = parseBearer(c.meta.authorization);
    if (bearer) return bearer;
  }

  return null;
}

function readHeader(h: HeadersLike, name: string): string | null {
  if (h instanceof Headers) return h.get(name);
  if (typeof (h as { get?: unknown }).get === 'function') {
    const val = (h as { get: (k: string) => string | null }).get(name);
    return val ?? null;
  }
  const obj = h as Record<string, string | string[] | undefined>;
  // case-insensitive lookup
  const k = Object.keys(obj).find((x) => x.toLowerCase() === name.toLowerCase());
  if (!k) return null;
  const v = obj[k];
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

function parseBearer(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = value.match(/^Bearer\s+(.+)$/i);
  return m ? m[1]!.trim() : null;
}
