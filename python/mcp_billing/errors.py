"""Errors surfaced through the MCP protocol when a paid tool call is denied."""

from __future__ import annotations


class BillingError(Exception):
    """Base for SDK errors visible to MCP clients."""

    mcp_error_code: int = -32000  # JSON-RPC server error range
    data: dict[str, object] | None = None

    def __init__(self, message: str, *, data: dict[str, object] | None = None) -> None:
        super().__init__(message)
        self.data = data

    def as_mcp_error(self) -> dict[str, object]:
        """Render as a JSON-RPC error object the MCP runtime can return to the client."""
        body: dict[str, object] = {"code": self.mcp_error_code, "message": str(self)}
        if self.data is not None:
            body["data"] = self.data
        return body


class PaymentRequired(BillingError):
    """Raised when the user has no active subscription. `data.checkout_url` is set."""

    mcp_error_code = -32001


class QuotaExceeded(BillingError):
    """Raised when the user is on a plan but has exhausted their quota."""

    mcp_error_code = -32002


class AuthenticationRequired(BillingError):
    """Raised when no Bearer token was present in the request context."""

    mcp_error_code = -32003


class PlatformUnavailable(BillingError):
    """Raised when the platform API is unreachable or returns 5xx."""

    mcp_error_code = -32004
