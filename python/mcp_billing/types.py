"""Shared dataclasses returned by the platform API."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


EntitlementReason = Literal[
    "no_subscription",
    "quota_exceeded",
    "plan_inactive",
    "past_due",
]


@dataclass(frozen=True, slots=True)
class Entitlement:
    """Result of a /v1/entitlement check."""

    allowed: bool
    plan_id: str | None = None
    used_today: int | None = None
    used_this_month: int | None = None
    daily_quota: int | None = None
    reason: EntitlementReason | None = None
    checkout_url: str | None = None


@dataclass(frozen=True, slots=True)
class MeterEvent:
    """Result of a /v1/meter call."""

    recorded: bool
    reason: Literal["duplicate"] | None = None


@dataclass(frozen=True, slots=True)
class Plan:
    """Per-tool pricing config supplied by the @billed_tool decorator."""

    plan: str | None = None
    price_per_call_cents: float = 0.0
    daily_quota_free: int | None = None
