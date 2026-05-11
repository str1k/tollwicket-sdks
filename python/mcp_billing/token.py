"""Extract the OAuth bearer token from an MCP request context.

The MCP Python SDK and FastMCP both expose the inbound request via context-vars or
function arguments named differently. We try several discovery paths so the
@billed_tool decorator works across them without per-framework branches.

Discovery order:
 1. A `token` keyword argument explicitly passed by the caller
 2. A `mcp_billing_token` ContextVar (set by an upstream middleware)
 3. The MCP SDK's request `Context.request_context.request.headers["authorization"]`
 4. Environment variable `MCP_BILLING_TEST_BEARER` (testing only)

If none of those produce a token we raise AuthenticationRequired so the MCP client
gets an actionable error instead of a silent permission grant.
"""

from __future__ import annotations

import contextvars
import os
from typing import Any

from mcp_billing.errors import AuthenticationRequired

# An upstream middleware (e.g., the MCP transport adapter) can set this to surface
# the bearer token without polluting tool function signatures.
mcp_billing_token: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "mcp_billing_token", default=None
)


def extract_bearer(*, kwargs: dict[str, Any]) -> str:
    """Return the bearer token or raise AuthenticationRequired."""
    # 1. Explicit kwarg (caller-supplied; useful for tests + custom integrations)
    explicit = kwargs.pop("token", None) if "token" in kwargs else None
    if isinstance(explicit, str) and explicit:
        return explicit

    # 2. ContextVar (set by middleware)
    via_ctx = mcp_billing_token.get()
    if via_ctx:
        return via_ctx

    # 3. MCP SDK Context object
    ctx = kwargs.get("ctx") or kwargs.get("context")
    token = _from_mcp_context(ctx)
    if token:
        return token

    # 4. Test override
    test_bearer = os.environ.get("MCP_BILLING_TEST_BEARER")
    if test_bearer:
        return test_bearer

    raise AuthenticationRequired(
        "No bearer token in request — the MCP client must complete the OAuth flow."
    )


def _from_mcp_context(ctx: Any) -> str | None:
    """Best-effort extraction from the MCP Python SDK's Context object.

    The shape has changed across SDK versions; we try several common access paths.
    """
    if ctx is None:
        return None
    # mcp.server.fastmcp.Context  ->  ctx.request_context.request.headers
    request_context = getattr(ctx, "request_context", None)
    if request_context is not None:
        request = getattr(request_context, "request", None) or request_context
        headers = getattr(request, "headers", None)
        if headers is not None:
            auth = _from_headers(headers)
            if auth:
                return auth
    # Direct .headers
    headers = getattr(ctx, "headers", None)
    if headers is not None:
        auth = _from_headers(headers)
        if auth:
            return auth
    return None


def _from_headers(headers: Any) -> str | None:
    """Pull the bearer from a Mapping or HeaderList without assuming a concrete type."""
    auth: str | None = None
    if hasattr(headers, "get"):
        try:
            auth = headers.get("authorization") or headers.get("Authorization")
        except Exception:
            auth = None
    elif isinstance(headers, dict):
        auth = headers.get("authorization") or headers.get("Authorization")
    if not isinstance(auth, str):
        return None
    if not auth.lower().startswith("bearer "):
        return None
    return auth.split(" ", 1)[1].strip() or None
