// Errors surfaced through the MCP protocol when a paid tool call is denied.
// Numeric codes match the Python SDK so MCP clients see consistent semantics across SDKs.

export class BillingError extends Error {
  /** JSON-RPC error code in the MCP server-error range. */
  readonly mcpErrorCode: number = -32000;
  readonly data?: Record<string, unknown>;

  constructor(message: string, data?: Record<string, unknown>) {
    super(message);
    this.name = 'BillingError';
    this.data = data;
  }

  /** Render as a JSON-RPC error object the MCP runtime can return to the client. */
  toMcpError(): { code: number; message: string; data?: Record<string, unknown> } {
    const body: { code: number; message: string; data?: Record<string, unknown> } = {
      code: this.mcpErrorCode,
      message: this.message,
    };
    if (this.data) body.data = this.data;
    return body;
  }
}

/** Raised when the user has no active subscription. `data.checkoutUrl` is set. */
export class PaymentRequired extends BillingError {
  override readonly mcpErrorCode = -32001;
  constructor(message: string, data?: Record<string, unknown>) {
    super(message, data);
    this.name = 'PaymentRequired';
  }
}

/** Raised when the user is on a plan but has exhausted their quota. */
export class QuotaExceeded extends BillingError {
  override readonly mcpErrorCode = -32002;
  constructor(message: string, data?: Record<string, unknown>) {
    super(message, data);
    this.name = 'QuotaExceeded';
  }
}

/** Raised when no Bearer token was present in the request context. */
export class AuthenticationRequired extends BillingError {
  override readonly mcpErrorCode = -32003;
  constructor(message: string, data?: Record<string, unknown>) {
    super(message, data);
    this.name = 'AuthenticationRequired';
  }
}

/** Raised when the platform API is unreachable or returns 5xx. */
export class PlatformUnavailable extends BillingError {
  override readonly mcpErrorCode = -32004;
  constructor(message: string, data?: Record<string, unknown>) {
    super(message, data);
    this.name = 'PlatformUnavailable';
  }
}
