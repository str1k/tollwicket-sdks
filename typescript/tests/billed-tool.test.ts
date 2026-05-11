import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AuthenticationRequired,
  PaymentRequired,
  PlatformUnavailable,
  QuotaExceeded,
  billedTool,
  configure,
  setDefaultClient,
  type BillingClient,
  type Entitlement,
  type MeterEvent,
} from '../src/index.js';

interface FakeClient extends BillingClient {
  entitlementCalls: Array<{ token: string; toolName: string; priceCents: number }>;
  meterCalls: Array<{ token: string; toolName: string; priceCents: number; requestId: string }>;
  setNextEntitlement(e: Entitlement): void;
  raiseOnEntitlement(err: Error | null): void;
  raiseOnMeter(err: Error | null): void;
}

function makeFake(): FakeClient {
  let nextEntitlement: Entitlement = { allowed: true, planId: 'plan_x' };
  const nextMeter: MeterEvent = { recorded: true };
  let entError: Error | null = null;
  let meterError: Error | null = null;
  const entitlementCalls: FakeClient['entitlementCalls'] = [];
  const meterCalls: FakeClient['meterCalls'] = [];

  const fake: FakeClient = {
    entitlementCalls,
    meterCalls,
    setNextEntitlement(e) {
      nextEntitlement = e;
    },
    raiseOnEntitlement(err) {
      entError = err;
    },
    raiseOnMeter(err) {
      meterError = err;
    },
    async checkEntitlement(args) {
      entitlementCalls.push(args);
      if (entError) throw entError;
      return nextEntitlement;
    },
    async recordMeter(args) {
      meterCalls.push(args);
      if (meterError) throw meterError;
      return nextMeter;
    },
  };
  return fake;
}

let fake: FakeClient;

beforeEach(() => {
  fake = makeFake();
  setDefaultClient(fake);
  configure({ failOpen: false });
});

afterEach(() => {
  setDefaultClient(null);
});

const search = billedTool(
  { plan: 'pro', pricePerCall: 0.01, toolName: 'search' },
  async (args: { query: string }, _ctx?) => `results for ${args.query}`,
);

describe('billedTool', () => {
  it('happy path: gates, runs, meters', async () => {
    const out = await search({ query: 'x' }, { meta: { bearer: 'tok' } });
    expect(out).toBe('results for x');
    expect(fake.entitlementCalls).toHaveLength(1);
    expect(fake.entitlementCalls[0]?.toolName).toBe('search');
    expect(fake.entitlementCalls[0]?.priceCents).toBe(1);
    // Meter is fire-and-forget; give the microtask a tick to settle
    await new Promise((r) => setTimeout(r, 5));
    expect(fake.meterCalls).toHaveLength(1);
  });

  it('no token → AuthenticationRequired', async () => {
    await expect(search({ query: 'x' })).rejects.toBeInstanceOf(AuthenticationRequired);
  });

  it('no_subscription → PaymentRequired with checkout url', async () => {
    fake.setNextEntitlement({
      allowed: false,
      reason: 'no_subscription',
      checkoutUrl: 'https://example/checkout',
    });
    await expect(search({ query: 'x' }, { meta: { bearer: 'tok' } })).rejects.toBeInstanceOf(PaymentRequired);
    try {
      await search({ query: 'x' }, { meta: { bearer: 'tok' } });
    } catch (e) {
      expect((e as PaymentRequired).data?.checkoutUrl).toBe('https://example/checkout');
    }
  });

  it('quota_exceeded → QuotaExceeded', async () => {
    fake.setNextEntitlement({
      allowed: false,
      reason: 'quota_exceeded',
      checkoutUrl: 'https://example/upgrade',
    });
    await expect(search({ query: 'x' }, { meta: { bearer: 'tok' } })).rejects.toBeInstanceOf(QuotaExceeded);
  });

  it('past_due → PaymentRequired', async () => {
    fake.setNextEntitlement({
      allowed: false,
      reason: 'past_due',
      checkoutUrl: 'https://example/billing',
    });
    await expect(search({ query: 'x' }, { meta: { bearer: 'tok' } })).rejects.toBeInstanceOf(PaymentRequired);
  });

  it('platform unavailable + failOpen=false → throws', async () => {
    fake.raiseOnEntitlement(new PlatformUnavailable('network'));
    await expect(search({ query: 'x' }, { meta: { bearer: 'tok' } })).rejects.toBeInstanceOf(PlatformUnavailable);
  });

  it('platform unavailable + failOpen=true → completes call', async () => {
    fake.raiseOnEntitlement(new PlatformUnavailable('network'));
    configure({ failOpen: true });
    const result = await search({ query: 'x' }, { meta: { bearer: 'tok' } });
    expect(result).toBe('results for x');
  });

  it('meter failure does not break the call', async () => {
    fake.raiseOnMeter(new Error('meter down'));
    const result = await search({ query: 'x' }, { meta: { bearer: 'tok' } });
    expect(result).toBe('results for x');
  });

  it('extracts token from common header shapes', async () => {
    // Headers object
    await search({ query: 'x' }, {
      request: { headers: new Headers({ authorization: 'Bearer h-headers' }) },
    } as unknown as object);
    expect(fake.entitlementCalls.at(-1)?.token).toBe('h-headers');

    // Plain object headers (case-insensitive)
    await search({ query: 'x' }, {
      headers: { Authorization: 'Bearer h-plain' },
    } as unknown as object);
    expect(fake.entitlementCalls.at(-1)?.token).toBe('h-plain');

    // requestContext.request.headers (mcp-sdk shape)
    await search({ query: 'x' }, {
      requestContext: { request: { headers: { authorization: 'bearer h-nested' } } },
    } as unknown as object);
    expect(fake.entitlementCalls.at(-1)?.token).toBe('h-nested');
  });

  it('attaches __mcpBilling metadata', () => {
    const meta = (search as unknown as { __mcpBilling: Record<string, unknown> }).__mcpBilling;
    expect(meta).toEqual({
      plan: 'pro',
      pricePerCallCents: 1,
      dailyQuotaFree: null,
    });
  });

  it('uses unique requestId per call', async () => {
    await search({ query: 'a' }, { meta: { bearer: 't' } });
    await search({ query: 'b' }, { meta: { bearer: 't' } });
    await new Promise((r) => setTimeout(r, 5));
    const ids = fake.meterCalls.map((c) => c.requestId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('renders BillingError as MCP error envelope', async () => {
    fake.setNextEntitlement({
      allowed: false,
      reason: 'no_subscription',
      checkoutUrl: 'https://example/checkout',
    });
    try {
      await search({ query: 'x' }, { meta: { bearer: 'tok' } });
    } catch (e) {
      const body = (e as PaymentRequired).toMcpError();
      expect(body.code).toBe(-32001);
      expect(body.data?.checkoutUrl).toBe('https://example/checkout');
    }
  });
});
