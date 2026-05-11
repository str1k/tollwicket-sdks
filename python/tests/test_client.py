"""Tests for the real BillingClient against a mocked HTTP layer."""

from __future__ import annotations

import httpx
import pytest

from mcp_billing import BillingClient, configure
from mcp_billing.errors import PlatformUnavailable


@pytest.fixture
def base_url() -> str:
    return "https://test.tollwicket.com"


async def _client_with(transport: httpx.MockTransport, base_url: str) -> BillingClient:
    configure(api_url=base_url)
    http = httpx.AsyncClient(transport=transport, base_url=base_url, timeout=2.0)
    return BillingClient(http_client=http)


async def test_check_entitlement_allowed(base_url: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/entitlement"
        assert request.headers["authorization"] == "Bearer t"
        return httpx.Response(200, json={"allowed": True, "plan_id": "p1", "daily_quota": 50})

    client = await _client_with(httpx.MockTransport(handler), base_url)
    ent = await client.check_entitlement(token="t", tool_name="search", price_cents=1)
    assert ent.allowed is True
    assert ent.plan_id == "p1"
    assert ent.daily_quota == 50


async def test_check_entitlement_denied(base_url: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "allowed": False,
                "reason": "no_subscription",
                "checkout_url": "https://co/x",
            },
        )

    client = await _client_with(httpx.MockTransport(handler), base_url)
    ent = await client.check_entitlement(token="t", tool_name="x", price_cents=0)
    assert ent.allowed is False
    assert ent.reason == "no_subscription"
    assert ent.checkout_url == "https://co/x"


async def test_check_entitlement_5xx_raises(base_url: str) -> None:
    handler = lambda _: httpx.Response(503, text="upstream down")
    client = await _client_with(httpx.MockTransport(handler), base_url)
    with pytest.raises(PlatformUnavailable):
        await client.check_entitlement(token="t", tool_name="x", price_cents=0)


async def test_check_entitlement_401_raises(base_url: str) -> None:
    handler = lambda _: httpx.Response(401, json={"error": "invalid_grant"})
    client = await _client_with(httpx.MockTransport(handler), base_url)
    with pytest.raises(PlatformUnavailable):
        await client.check_entitlement(token="t", tool_name="x", price_cents=0)


async def test_record_meter_recorded(base_url: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/meter"
        return httpx.Response(200, json={"recorded": True})

    client = await _client_with(httpx.MockTransport(handler), base_url)
    res = await client.record_meter(token="t", tool_name="x", price_cents=1, request_id="r")
    assert res.recorded is True


async def test_record_meter_duplicate(base_url: str) -> None:
    handler = lambda _: httpx.Response(200, json={"recorded": False, "reason": "duplicate"})
    client = await _client_with(httpx.MockTransport(handler), base_url)
    res = await client.record_meter(token="t", tool_name="x", price_cents=1, request_id="r")
    assert res.recorded is False
    assert res.reason == "duplicate"


async def test_server_id_included_when_configured(base_url: str) -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        import json

        captured.update(json.loads(request.content))
        return httpx.Response(200, json={"allowed": True})

    configure(server_id="srv-uuid")
    client = await _client_with(httpx.MockTransport(handler), base_url)
    await client.check_entitlement(token="t", tool_name="x", price_cents=0)
    assert captured["mcp_server_id"] == "srv-uuid"
