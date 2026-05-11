"""Minimal FastMCP server with one paid tool.

Run:
    pip install -e '..[fastmcp]'      # install mcp-billing + fastmcp
    export MCP_BILLING_SERVER_ID=<your server uuid from `mcp_servers.id`>
    export MCP_BILLING_API_URL=https://auth.tollwicket.com   # or http://localhost:8787 for local
    python fastmcp_example.py
"""

from __future__ import annotations

from fastmcp import FastMCP

from mcp_billing import billed_tool

server = FastMCP("Demo billed server")


@server.tool()
@billed_tool(plan="pro", price_per_call=0.01, daily_quota_free=50)
async def search_docs(query: str) -> str:
    """Search the docs (paid tool)."""
    return f"results for: {query}"


@server.tool()
async def healthcheck() -> str:
    """Free, ungated."""
    return "ok"


if __name__ == "__main__":
    server.run()
