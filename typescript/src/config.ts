// SDK configuration. Read from env at module load; overridable via configure().

export interface Settings {
  apiUrl: string;
  serverId: string | null;
  timeoutMs: number;
  /** When the platform is unreachable, allow calls through (default: false = fail-closed). */
  failOpen: boolean;
}

const _settings: Settings = {
  apiUrl: (process.env.MCP_BILLING_API_URL ?? 'https://auth.tollwicket.com').replace(/\/$/, ''),
  serverId: process.env.MCP_BILLING_SERVER_ID ?? null,
  timeoutMs: parseInt(process.env.MCP_BILLING_TIMEOUT_MS ?? '5000', 10),
  failOpen: ['1', 'true', 'yes'].includes((process.env.MCP_BILLING_FAIL_OPEN ?? '').toLowerCase()),
};

export function settings(): Settings {
  return _settings;
}

export function configure(overrides: Partial<Settings>): void {
  if (overrides.apiUrl !== undefined) _settings.apiUrl = overrides.apiUrl.replace(/\/$/, '');
  if (overrides.serverId !== undefined) _settings.serverId = overrides.serverId;
  if (overrides.timeoutMs !== undefined) _settings.timeoutMs = overrides.timeoutMs;
  if (overrides.failOpen !== undefined) _settings.failOpen = overrides.failOpen;
}
