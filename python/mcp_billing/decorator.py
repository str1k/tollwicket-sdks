"""@billed_tool — wraps an async tool function with platform billing.

Per-call flow:
  1. Extract Bearer token from MCP context
  2. POST /v1/entitlement → if denied, raise PaymentRequired/QuotaExceeded with checkout_url
  3. Run the wrapped handler
  4. POST /v1/meter on success (best-effort; errors are logged but don't fail the call,
     because the meter endpoint is idempotent and we'd rather complete one good call
     than refuse to bill it)
"""

from __future__ import annotations

import functools
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, ParamSpec, TypeVar, cast

from mcp_billing.client import get_default_client, BillingClient
from mcp_billing.errors import (
    AuthenticationRequired,
    PaymentRequired,
    PlatformUnavailable,
    QuotaExceeded,
)
from mcp_billing.config import settings
from mcp_billing.token import extract_bearer

logger = logging.getLogger("mcp_billing")

P = ParamSpec("P")
R = TypeVar("R")


def billed_tool(
    *,
    plan: str | None = None,
    price_per_call: float = 0.0,
    daily_quota_free: int | None = None,
    client: BillingClient | None = None,
) -> Callable[[Callable[P, Awaitable[R]]], Callable[P, Awaitable[R]]]:
    """Decorator that gates a tool function on platform entitlement state.

    Args:
        plan: Plan slug this tool is part of (e.g. ``"pro"``). Stored as metadata
              on meter events; gating happens against the user's actual plan.
        price_per_call: Per-call price in dollars (e.g. 0.01 = $0.01). Sent to the
              meter endpoint on success and used for the entitlement gate check.
        daily_quota_free: Documented daily quota for users on the free plan. Currently
              informational; the actual quota lives on `plans.daily_quota` in the DB.
        client: Optional BillingClient override (defaults to the module-level singleton).
    """
    _ = plan, daily_quota_free  # currently informational; reserved for future use

    price_cents = float(price_per_call) * 100.0

    def decorator(fn: Callable[P, Awaitable[R]]) -> Callable[P, Awaitable[R]]:
        if not callable(fn):
            raise TypeError("@billed_tool can only be applied to async functions")

        tool_name = getattr(fn, "__name__", "<unknown>")

        @functools.wraps(fn)
        async def wrapped(*args: P.args, **kwargs: P.kwargs) -> R:
            ent_client = client or get_default_client()

            # Token extraction may raise AuthenticationRequired — let it propagate.
            token = extract_bearer(kwargs=cast(dict[str, Any], kwargs))

            # Pre-call gate
            try:
                ent = await ent_client.check_entitlement(
                    token=token,
                    tool_name=tool_name,
                    price_cents=price_cents,
                )
            except PlatformUnavailable as e:
                if settings().fail_open:
                    logger.warning("entitlement check failed open: %s", e)
                    return await fn(*args, **kwargs)
                raise

            if not ent.allowed:
                _raise_for_reason(ent.reason, ent.checkout_url, tool_name)

            # Run the actual tool
            result = await fn(*args, **kwargs)

            # Post-call meter (best-effort)
            try:
                await ent_client.record_meter(
                    token=token,
                    tool_name=tool_name,
                    price_cents=price_cents,
                    request_id=str(uuid.uuid4()),
                )
            except Exception:
                logger.exception("meter record failed for tool=%s", tool_name)

            return result

        # Carry metadata so introspection / dashboards can inspect a tool's pricing
        wrapped.__mcp_billing__ = {  # type: ignore[attr-defined]
            "plan": plan,
            "price_per_call_cents": price_cents,
            "daily_quota_free": daily_quota_free,
        }
        return wrapped

    return decorator


def _raise_for_reason(
    reason: str | None,
    checkout_url: str | None,
    tool_name: str,
) -> None:
    data: dict[str, object] = {"tool": tool_name}
    if checkout_url:
        data["checkout_url"] = checkout_url
    if reason == "quota_exceeded":
        raise QuotaExceeded("Quota exceeded for this tool. Upgrade for more.", data=data)
    if reason in ("no_subscription", "plan_inactive"):
        raise PaymentRequired(
            "This tool requires a subscription. Open the checkout URL to subscribe.",
            data=data,
        )
    if reason == "past_due":
        raise PaymentRequired(
            "Your subscription is past due. Update payment to continue.",
            data=data,
        )
    # Catch-all
    raise PaymentRequired("Tool call denied by platform.", data=data)


# Re-export for convenience
__all__ = ["billed_tool", "AuthenticationRequired"]
