# mcp-billing (Python SDK)

```bash
pip install mcp-billing
```

```python
from mcp_billing import billed_tool

@billed_tool(plan="pro", price_per_call=0.01, daily_quota_free=100)
async def search_docs(query: str) -> str:
    ...
```

That's it. Auth, plan gating, quota enforcement, metering, and Stripe payouts are handled by the platform.

See `examples/fastmcp_example.py` for a runnable end-to-end demo.

## Configuration

Two environment variables in your MCP server process:

| Var | What |
|---|---|
| `MCP_BILLING_API_URL` | Base URL of the mcp-billing platform (default: production) |
| `MCP_BILLING_SERVER_ID` | Your MCP server's ID, issued at signup |

## Pricing

Free for hobby projects. Plans from $39/mo when your project starts earning. You always keep 100% of customer payments — they pay your Stripe directly.
