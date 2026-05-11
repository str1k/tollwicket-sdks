// HTTP client to the Tollwicket Workers API. Uses native fetch (Node ≥18, Workers,
// Deno, Bun, browsers — works everywhere fetch exists).

import { settings } from './config.js';
import { PlatformUnavailable } from './errors.js';
import type { Entitlement, MeterEvent } from './types.js';

export interface BillingClient {
  checkEntitlement(args: {
    token: string;
    toolName: string;
    priceCents: number;
  }): Promise<Entitlement>;

  recordMeter(args: {
    token: string;
    toolName: string;
    priceCents: number;
    requestId: string;
  }): Promise<MeterEvent>;
}

export function createBillingClient(opts: { fetchImpl?: typeof fetch } = {}): BillingClient {
  const fetchImpl = opts.fetchImpl ?? fetch;

  async function call<T>(
    path: string,
    body: Record<string, unknown>,
    token: string,
  ): Promise<T> {
    const cfg = settings();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    let res: Response;
    try {
      res = await fetchImpl(`${cfg.apiUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      throw new PlatformUnavailable(`request to ${path} failed: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
    if (res.status >= 500) {
      throw new PlatformUnavailable(`${path} returned ${res.status}`);
    }
    if (res.status === 401) {
      throw new PlatformUnavailable('invalid bearer token');
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new PlatformUnavailable(`${path} returned ${res.status}: ${text}`);
    }
    return (await res.json()) as T;
  }

  function withServerId(body: Record<string, unknown>): Record<string, unknown> {
    const sid = settings().serverId;
    return sid ? { ...body, mcp_server_id: sid } : body;
  }

  return {
    async checkEntitlement({ token, toolName, priceCents }) {
      const data = await call<Record<string, unknown>>(
        '/v1/entitlement',
        withServerId({ tool_name: toolName, price_cents: priceCents }),
        token,
      );
      return {
        allowed: Boolean(data.allowed),
        planId: data.plan_id as string | undefined,
        usedToday: data.used_today as number | undefined,
        usedThisMonth: data.used_this_month as number | undefined,
        dailyQuota: (data.daily_quota as number | null | undefined) ?? null,
        reason: data.reason as Entitlement['reason'],
        checkoutUrl: data.checkout_url as string | undefined,
      };
    },

    async recordMeter({ token, toolName, priceCents, requestId }) {
      const data = await call<Record<string, unknown>>(
        '/v1/meter',
        withServerId({
          tool_name: toolName,
          price_cents: priceCents,
          request_id: requestId,
        }),
        token,
      );
      return {
        recorded: Boolean(data.recorded),
        reason: data.reason as MeterEvent['reason'],
      };
    },
  };
}

// Module-level singleton. Most apps want one client per process.
let _default: BillingClient | null = null;

export function getDefaultClient(): BillingClient {
  if (!_default) _default = createBillingClient();
  return _default;
}

export function setDefaultClient(client: BillingClient | null): void {
  _default = client;
}
