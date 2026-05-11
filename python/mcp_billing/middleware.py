"""Server-wide middleware that bills every tool call without per-tool decorators.

Use this when retrofitting an existing MCP server. Any tool registered on the server
gets billed at a uniform price; per-tool overrides are still possible via @billed_tool
(which short-circuits the middleware via a marker attribute).

Designed to plug into both FastMCP (fastmcp.FastMCP) and the official MCP Python SDK
(mcp.server.fastmcp.FastMCP). The integration point is the same: wrap the server's
tool handler dispatch.

Usage:

    from mcp_billing import BillingMiddleware

    server = FastMCP("My Server")
    BillingMiddleware(server, default_price_per_call=0.005).install()
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from mcp_billing.client import get_default_client, BillingClient
from mcp_billing.errors import (
    PaymentRequired,
    PlatformUnavailable,
    QuotaExceeded,
)
from mcp_billing.config import settings
from mcp_billing.decorator import _raise_for_reason
from mcp_billing.token import extract_bearer

logger = logging.getLogger("mcp_billing")


class BillingMiddleware:
    """Wraps a FastMCP-compatible server's tool dispatch with billing checks."""

    def __init__(
        self,
        server: Any,
        *,
        default_price_per_call: float = 0.0,
        client: BillingClient | None = None,
    ) -> None:
        self.server = server
        self.default_price_cents = float(default_price_per_call) * 100.0
        self.client = client

    def install(self) -> None:
        """Monkey-patch the server's tool dispatch to gate every call.

        Both FastMCP variants expose a low-level `call_tool` method that handles a
        single invocation. We wrap it. Per-tool decorators (@billed_tool) set a
        ``__mcp_billing__`` attribute that we check to avoid double-billing.
        """
        original = getattr(self.server, "call_tool", None)
        if original is None or not callable(original):
            raise TypeError(
                "BillingMiddleware: server has no `call_tool` method; "
                "is this a FastMCP/MCP Python SDK server?"
            )

        ent_client = self.client or get_default_client()
        default_price = self.default_price_cents

        async def wrapped(name: str, arguments: dict[str, Any], *args: Any, **kwargs: Any) -> Any:
            # If the underlying tool is decorated with @billed_tool, the decorator
            # handles billing itself — pass through.
            tool = self._get_tool(name)
            if tool is not None and getattr(tool, "__mcp_billing__", None):
                return await original(name, arguments, *args, **kwargs)

            token = extract_bearer(kwargs=dict(arguments))

            try:
                ent = await ent_client.check_entitlement(
                    token=token,
                    tool_name=name,
                    price_cents=default_price,
                )
            except PlatformUnavailable as e:
                if settings().fail_open:
                    logger.warning("entitlement check failed open: %s", e)
                    return await original(name, arguments, *args, **kwargs)
                raise

            if not ent.allowed:
                _raise_for_reason(ent.reason, ent.checkout_url, name)

            result = await original(name, arguments, *args, **kwargs)

            try:
                await ent_client.record_meter(
                    token=token,
                    tool_name=name,
                    price_cents=default_price,
                    request_id=str(uuid.uuid4()),
                )
            except Exception:
                logger.exception("meter record failed for tool=%s", name)

            return result

        self.server.call_tool = wrapped  # type: ignore[assignment]

    def _get_tool(self, name: str) -> Any:
        """Best-effort tool lookup across FastMCP variants."""
        # FastMCP exposes `_tools` or `tools`; the SDK uses `_tool_manager`
        for attr in ("_tools", "tools"):
            registry = getattr(self.server, attr, None)
            if isinstance(registry, dict) and name in registry:
                tool = registry[name]
                # FastMCP wraps the function in a Tool object; underlying fn is `tool.fn`
                return getattr(tool, "fn", tool)
        manager = getattr(self.server, "_tool_manager", None)
        if manager is not None:
            tool = getattr(manager, "get_tool", lambda *_: None)(name)
            if tool is not None:
                return getattr(tool, "fn", tool)
        return None
