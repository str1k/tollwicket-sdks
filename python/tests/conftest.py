"""Test fixtures — patch the BillingClient with an in-memory fake so tests don't need a Worker."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any

import pytest

from mcp_billing import client as client_mod
from mcp_billing import config as config_mod
from mcp_billing.types import Entitlement, MeterEvent


@dataclass
class FakeClient:
    """In-memory stand-in for BillingClient with introspectable call log."""

    next_entitlement: Entitlement = field(
        default_factory=lambda: Entitlement(allowed=True, plan_id="plan_x")
    )
    next_meter: MeterEvent = field(default_factory=lambda: MeterEvent(recorded=True))
    entitlement_calls: list[dict[str, Any]] = field(default_factory=list)
    meter_calls: list[dict[str, Any]] = field(default_factory=list)
    raise_on_entitlement: Exception | None = None
    raise_on_meter: Exception | None = None

    async def check_entitlement(self, *, token: str, tool_name: str, price_cents: float) -> Entitlement:
        self.entitlement_calls.append(
            {"token": token, "tool_name": tool_name, "price_cents": price_cents}
        )
        if self.raise_on_entitlement:
            raise self.raise_on_entitlement
        return self.next_entitlement

    async def record_meter(
        self, *, token: str, tool_name: str, price_cents: float, request_id: str
    ) -> MeterEvent:
        self.meter_calls.append(
            {
                "token": token,
                "tool_name": tool_name,
                "price_cents": price_cents,
                "request_id": request_id,
            }
        )
        if self.raise_on_meter:
            raise self.raise_on_meter
        return self.next_meter

    async def aclose(self) -> None:  # for parity with the real client
        pass


@pytest.fixture
def fake_client() -> Iterator[FakeClient]:
    fc = FakeClient()
    client_mod.set_default_client(fc)  # type: ignore[arg-type]
    try:
        yield fc
    finally:
        client_mod.set_default_client(None)


@pytest.fixture(autouse=True)
def reset_settings() -> Iterator[None]:
    """Reset SDK settings between tests so they don't leak."""
    snap = (
        config_mod._settings.api_url,
        config_mod._settings.server_id,
        config_mod._settings.timeout_seconds,
        config_mod._settings.fail_open,
    )
    yield
    (
        config_mod._settings.api_url,
        config_mod._settings.server_id,
        config_mod._settings.timeout_seconds,
        config_mod._settings.fail_open,
    ) = snap
