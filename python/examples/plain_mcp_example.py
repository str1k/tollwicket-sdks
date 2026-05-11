"""Same example, but using the official MCP Python SDK (mcp.server.fastmcp.FastMCP).

Run:
    pip install -e '..[mcp]'
    export MCP_BILLING_SERVER_ID=<your server uuid>
    python plain_mcp_example.py
"""

from __future__ import annotations

from mcp.server.fastmcp import FastMCP

from mcp_billing import billed_tool

server = FastMCP("Demo billed server")


@server.tool()
@billed_tool(plan="pro", price_per_call=0.01)
async def search_docs(query: str) -> str:
    return f"results for: {query}"


if __name__ == "__main__":
    server.run()
