"""mcp-billing — cross-LLM billing layer for MCP server authors.

Quickstart:

    from mcp_billing import billed_tool

    @billed_tool(plan="pro", price_per_call=0.01, daily_quota_free=100)
    async def search_docs(query: str) -> str:
        ...
"""

from mcp_billing.client import BillingClient, get_default_client, set_default_client
from mcp_billing.config import configure, settings
from mcp_billing.decorator import billed_tool
from mcp_billing.errors import (
    AuthenticationRequired,
    BillingError,
    PaymentRequired,
    PlatformUnavailable,
    QuotaExceeded,
)
from mcp_billing.middleware import BillingMiddleware
from mcp_billing.token import mcp_billing_token
from mcp_billing.types import Entitlement, MeterEvent, Plan

__version__ = "0.0.1"

__all__ = [
    "billed_tool",
    "BillingMiddleware",
    "BillingClient",
    "BillingError",
    "PaymentRequired",
    "QuotaExceeded",
    "AuthenticationRequired",
    "PlatformUnavailable",
    "Entitlement",
    "MeterEvent",
    "Plan",
    "configure",
    "settings",
    "get_default_client",
    "set_default_client",
    "mcp_billing_token",
    "__version__",
]
