// billedTool() — wraps an MCP tool handler with platform billing.
//
// Per-call flow:
//   1. Extract Bearer token from the MCP context (or AsyncLocalStorage / explicit arg)
//   2. POST /v1/entitlement → if denied, throw PaymentRequired/QuotaExceeded with checkoutUrl
//   3. Run the wrapped handler
//   4. POST /v1/meter on success (best-effort; logged on failure but doesn't fail the call —
//      meter is idempotent and we'd rather complete one good call than refuse to bill it)

import { getDefaultClient, type BillingClient } from './client.js';
import { settings } from './config.js';
import {
  PaymentRequired,
  QuotaExceeded,
  PlatformUnavailable,
} from './errors.js';
import { extractBearer } from './token.js';
import type { BilledToolOptions, EntitlementReason } from './types.js';

type Handler<A, R> = (args: A, ctx?: unknown) => Promise<R> | R;

interface BilledToolMeta {
  __mcpBilling: {
    plan?: string;
    pricePerCallCents: number;
    dailyQuotaFree?: number | null;
  };
}

/**
 * Wrap an async tool handler with billing. The wrapped handler has the same signature
 * as the original — drop-in replacement.
 *
 * @example
 *   import { billedTool } from '@tollwicket/sdk';
 *
 *   server.tool(
 *     'search_docs',
 *     { query: z.string() },
 *     billedTool(
 *       { plan: 'pro', pricePerCall: 0.01, dailyQuotaFree: 100 },
 *       async ({ query }) => await yourSearch(query),
 *     ),
 *   );
 */
export function billedTool<A, R>(
  options: BilledToolOptions,
  handler: Handler<A, R>,
  client?: BillingClient,
): Handler<A, R> & BilledToolMeta {
  const priceCents = options.pricePerCall * 100;
  const toolName = options.toolName ?? handler.name ?? '<anonymous>';

  const wrapped = async (args: A, ctx?: unknown): Promise<R> => {
    const c = client ?? getDefaultClient();
    const token = extractBearer({ ctx, token: undefined });

    // Pre-call gate
    let entResult;
    try {
      entResult = await c.checkEntitlement({ token, toolName, priceCents });
    } catch (err) {
      if (err instanceof PlatformUnavailable && settings().failOpen) {
        // fail-open opt-in: complete the call and skip metering
        // eslint-disable-next-line no-console
        console.warn('[mcp-billing] entitlement check failed open:', err.message);
        return handler(args, ctx);
      }
      throw err;
    }

    if (!entResult.allowed) {
      throwForReason(entResult.reason, entResult.checkoutUrl, toolName);
    }

    const result = await handler(args, ctx);

    // Post-call meter (best-effort)
    void (async () => {
      try {
        await c.recordMeter({
          token,
          toolName,
          priceCents,
          requestId: cryptoRandomId(),
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`[mcp-billing] meter record failed for tool=${toolName}:`, err);
      }
    })();

    return result;
  };

  // Attach metadata for introspection (dashboards, debugging)
  Object.defineProperty(wrapped, '__mcpBilling', {
    value: {
      plan: options.plan,
      pricePerCallCents: priceCents,
      dailyQuotaFree: options.dailyQuotaFree ?? null,
    },
    enumerable: false,
    writable: false,
  });

  return wrapped as Handler<A, R> & BilledToolMeta;
}

function throwForReason(
  reason: EntitlementReason | undefined,
  checkoutUrl: string | undefined,
  toolName: string,
): never {
  const data: Record<string, unknown> = { tool: toolName };
  if (checkoutUrl) data.checkoutUrl = checkoutUrl;

  if (reason === 'quota_exceeded') {
    throw new QuotaExceeded('Quota exceeded for this tool. Upgrade for more.', data);
  }
  if (reason === 'past_due') {
    throw new PaymentRequired(
      'Your subscription is past due. Update payment to continue.',
      data,
    );
  }
  if (reason === 'no_subscription' || reason === 'plan_inactive') {
    throw new PaymentRequired(
      'This tool requires a subscription. Open the checkout URL to subscribe.',
      data,
    );
  }
  throw new PaymentRequired('Tool call denied by platform.', data);
}

// Cross-runtime UUID v4. Workers, Node ≥19, Deno, Bun, browsers all expose crypto.randomUUID.
function cryptoRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback: 16 random bytes formatted as UUID v4
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(b);
  } else {
    for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  }
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
