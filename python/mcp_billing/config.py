"""SDK configuration — read from env at import time, overridable via configure()."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(slots=True)
class Settings:
    api_url: str = "https://auth.tollwicket.com"
    server_id: str | None = None
    timeout_seconds: float = 5.0
    # If True, when the platform is unreachable we let calls through (fail-open).
    # Default fail-closed: better to deny than to give away paid functionality.
    fail_open: bool = False


_settings = Settings(
    api_url=os.getenv("MCP_BILLING_API_URL", "https://auth.tollwicket.com").rstrip("/"),
    server_id=os.getenv("MCP_BILLING_SERVER_ID"),
    timeout_seconds=float(os.getenv("MCP_BILLING_TIMEOUT", "5.0")),
    fail_open=os.getenv("MCP_BILLING_FAIL_OPEN", "").lower() in {"1", "true", "yes"},
)


def settings() -> Settings:
    return _settings


def configure(
    *,
    api_url: str | None = None,
    server_id: str | None = None,
    timeout_seconds: float | None = None,
    fail_open: bool | None = None,
) -> None:
    """Override SDK settings programmatically (mostly for tests)."""
    if api_url is not None:
        _settings.api_url = api_url.rstrip("/")
    if server_id is not None:
        _settings.server_id = server_id
    if timeout_seconds is not None:
        _settings.timeout_seconds = timeout_seconds
    if fail_open is not None:
        _settings.fail_open = fail_open
