from __future__ import annotations

import pytest

from mcp_billing import (
    AuthenticationRequired,
    PaymentRequired,
    PlatformUnavailable,
    QuotaExceeded,
    billed_tool,
    configure,
)
from mcp_billing.types import Entitlement, MeterEvent


@billed_tool(plan="pro", price_per_call=0.01, daily_quota_free=100)
async def search_docs(query: str) -> str:
    return f"results for {query}"


async def test_happy_path(fake_client) -> None:
    out = await search_docs("python", token="tok-good")
    assert out == "results for python"
    assert len(fake_client.entitlement_calls) == 1
    assert fake_client.entitlement_calls[0]["tool_name"] == "search_docs"
    assert fake_client.entitlement_calls[0]["price_cents"] == 1.0
    assert len(fake_client.meter_calls) == 1
    assert fake_client.meter_calls[0]["tool_name"] == "search_docs"


async def test_no_token_raises_auth_required(fake_client) -> None:
    with pytest.raises(AuthenticationRequired):
        await search_docs("x")


async def test_no_subscription_raises_payment_required(fake_client) -> None:
    fake_client.next_entitlement = Entitlement(
        allowed=False, reason="no_subscription", checkout_url="https://example/checkout"
    )
    with pytest.raises(PaymentRequired) as excinfo:
        await search_docs("x", token="tok")
    assert excinfo.value.data is not None
    assert excinfo.value.data["checkout_url"] == "https://example/checkout"


async def test_quota_exceeded_raises(fake_client) -> None:
    fake_client.next_entitlement = Entitlement(
        allowed=False, reason="quota_exceeded", checkout_url="https://example/upgrade"
    )
    with pytest.raises(QuotaExceeded):
        await search_docs("x", token="tok")


async def test_past_due_raises_payment_required(fake_client) -> None:
    fake_client.next_entitlement = Entitlement(
        allowed=False, reason="past_due", checkout_url="https://example/billing"
    )
    with pytest.raises(PaymentRequired):
        await search_docs("x", token="tok")


async def test_meter_failure_does_not_fail_call(fake_client) -> None:
    fake_client.raise_on_meter = RuntimeError("meter down")
    out = await search_docs("x", token="tok")
    assert out == "results for x"  # call still completes


async def test_entitlement_unavailable_default_fail_closed(fake_client) -> None:
    fake_client.raise_on_entitlement = PlatformUnavailable("network")
    with pytest.raises(PlatformUnavailable):
        await search_docs("x", token="tok")


async def test_entitlement_unavailable_fail_open(fake_client) -> None:
    fake_client.raise_on_entitlement = PlatformUnavailable("network")
    configure(fail_open=True)
    out = await search_docs("x", token="tok")
    assert out == "results for x"


async def test_decorator_metadata_attached() -> None:
    meta = getattr(search_docs, "__mcp_billing__", None)
    assert meta is not None
    assert meta["plan"] == "pro"
    assert meta["price_per_call_cents"] == 1.0
    assert meta["daily_quota_free"] == 100


async def test_token_from_context_var(fake_client) -> None:
    from mcp_billing import mcp_billing_token

    token_handle = mcp_billing_token.set("ctx-tok")
    try:
        await search_docs("x")
    finally:
        mcp_billing_token.reset(token_handle)
    assert fake_client.entitlement_calls[0]["token"] == "ctx-tok"


async def test_unique_request_ids(fake_client) -> None:
    await search_docs("a", token="t")
    await search_docs("b", token="t")
    ids = [c["request_id"] for c in fake_client.meter_calls]
    assert len(ids) == 2
    assert ids[0] != ids[1]


async def test_paymentrequired_renders_as_mcp_error(fake_client) -> None:
    fake_client.next_entitlement = Entitlement(
        allowed=False, reason="no_subscription", checkout_url="https://example/checkout"
    )
    try:
        await search_docs("x", token="tok")
    except PaymentRequired as e:
        body = e.as_mcp_error()
        assert body["code"] == -32001
        assert "checkout_url" in body["data"]  # type: ignore[index]
        assert body["data"]["checkout_url"] == "https://example/checkout"  # type: ignore[index]
    else:
        raise AssertionError("PaymentRequired was not raised")
