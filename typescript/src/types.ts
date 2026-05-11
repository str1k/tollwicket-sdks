// Public types — mirror the Python SDK's shape so cross-language docs read consistently.

export type EntitlementReason =
  | 'no_subscription'
  | 'quota_exceeded'
  | 'plan_inactive'
  | 'past_due';

export interface Entitlement {
  allowed: boolean;
  planId?: string;
  usedToday?: number;
  usedThisMonth?: number;
  dailyQuota?: number | null;
  reason?: EntitlementReason;
  checkoutUrl?: string;
}

export interface MeterEvent {
  recorded: boolean;
  reason?: 'duplicate';
}

export interface BilledToolOptions {
  /** Plan slug this tool is part of (informational; gating uses the user's actual plan). */
  plan?: string;
  /** Per-call price in dollars (e.g. 0.01 = 1¢). Sent to entitlement + meter. */
  pricePerCall: number;
  /** Documented daily quota for the free plan (informational; real quota lives in DB). */
  dailyQuotaFree?: number | null;
  /** Override the tool name (defaults to the wrapped function's `.name`). */
  toolName?: string;
}
