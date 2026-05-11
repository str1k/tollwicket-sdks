"""Async HTTP client to the Tollwicket Workers API."""

from __future__ import annotations

import httpx

from mcp_billing.config import settings
from mcp_billing.errors import PlatformUnavailable
from mcp_billing.types import Entitlement, MeterEvent


class BillingClient:
    """Thin async wrapper around /v1/entitlement and /v1/meter."""

    def __init__(self, *, http_client: httpx.AsyncClient | None = None) -> None:
        self._client = http_client
        self._owns_client = http_client is None

    async def _httpx(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(
                base_url=settings().api_url,
                timeout=settings().timeout_seconds,
            )
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and self._owns_client:
            await self._client.aclose()
            self._client = None

    async def check_entitlement(
        self,
        *,
        token: str,
        tool_name: str,
        price_cents: float,
    ) -> Entitlement:
        client = await self._httpx()
        body: dict[str, object] = {
            "tool_name": tool_name,
            "price_cents": price_cents,
        }
        if settings().server_id:
            body["mcp_server_id"] = settings().server_id
        try:
            r = await client.post(
                "/v1/entitlement",
                json=body,
                headers={"authorization": f"Bearer {token}"},
            )
        except httpx.RequestError as e:
            raise PlatformUnavailable(f"entitlement check failed: {e}") from e
        if r.status_code >= 500:
            raise PlatformUnavailable(f"entitlement check 5xx: {r.status_code}")
        if r.status_code == 401:
            # Bubble up — caller (decorator) maps this to AuthenticationRequired.
            raise PlatformUnavailable("invalid bearer token")
        r.raise_for_status()
        data = r.json()
        return Entitlement(
            allowed=bool(data.get("allowed")),
            plan_id=data.get("plan_id"),
            used_today=data.get("used_today"),
            used_this_month=data.get("used_this_month"),
            daily_quota=data.get("daily_quota"),
            reason=data.get("reason"),
            checkout_url=data.get("checkout_url"),
        )

    async def record_meter(
        self,
        *,
        token: str,
        tool_name: str,
        price_cents: float,
        request_id: str,
    ) -> MeterEvent:
        client = await self._httpx()
        body: dict[str, object] = {
            "tool_name": tool_name,
            "price_cents": price_cents,
            "request_id": request_id,
        }
        if settings().server_id:
            body["mcp_server_id"] = settings().server_id
        try:
            r = await client.post(
                "/v1/meter",
                json=body,
                headers={"authorization": f"Bearer {token}"},
            )
        except httpx.RequestError as e:
            raise PlatformUnavailable(f"meter record failed: {e}") from e
        if r.status_code >= 500:
            raise PlatformUnavailable(f"meter record 5xx: {r.status_code}")
        r.raise_for_status()
        data = r.json()
        return MeterEvent(
            recorded=bool(data.get("recorded")),
            reason=data.get("reason"),
        )


# Module-level singleton — most apps want one client per process.
_default_client: BillingClient | None = None


def get_default_client() -> BillingClient:
    global _default_client
    if _default_client is None:
        _default_client = BillingClient()
    return _default_client


def set_default_client(client: BillingClient | None) -> None:
    """For tests: replace (or clear) the module-level client."""
    global _default_client
    _default_client = client
