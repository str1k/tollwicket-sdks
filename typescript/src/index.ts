// @tollwicket/sdk — public API
//
//   import { billedTool } from '@tollwicket/sdk';
//
//   server.tool('search_docs', { query: z.string() },
//     billedTool({ pricePerCall: 0.01 }, async ({ query }) => yourSearch(query)),
//   );

export { billedTool } from './billed-tool.js';
export {
  createBillingClient,
  getDefaultClient,
  setDefaultClient,
  type BillingClient,
} from './client.js';
export { configure, settings, type Settings } from './config.js';
export {
  AuthenticationRequired,
  BillingError,
  PaymentRequired,
  PlatformUnavailable,
  QuotaExceeded,
} from './errors.js';
export { extractBearer, tokenStore } from './token.js';
export type {
  BilledToolOptions,
  Entitlement,
  EntitlementReason,
  MeterEvent,
} from './types.js';
