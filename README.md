# Tollwicket SDKs

Open-source SDKs for [Tollwicket](https://tollwicket.com) — the billing layer for MCP (Model Context Protocol) servers. Drop one of these on your tools and you get OAuth, paywalls, quotas, and metering.

Pick the integration that fits your stack:

| Integration | When to use | Install |
|---|---|---|
| **[Python SDK](./python)** | You're writing your MCP server in Python (FastMCP, plain MCP, anything) | `pip install mcp-billing` |
| **[TypeScript SDK](./typescript)** | You're writing your MCP server in TypeScript / Node | `npm install @tollwicket/sdk` |
| **[HTTP API](./openapi)** | Your language has no SDK yet (Go, Rust, Ruby, PHP, …) | Two REST calls — see OpenAPI spec |
| **[Sidecar (Docker)](./sidecar)** | You can't or don't want to modify the upstream MCP server | `docker run tollwicket/sidecar` + one YAML |

All four hit the same backend (`https://auth.tollwicket.com`) and behave identically — pick the one with the lowest friction for your codebase.

## Quick example (Python)

```python
from mcp_billing import billed_tool

@billed_tool(plan="pro", price_per_call=0.01, daily_quota_free=100)
async def search_docs(query: str):
    return await your_real_search_function(query)
```

That's the whole integration. The decorator handles the OAuth/paywall/meter flow on every call.

## Repo layout

```
tollwicket-sdks/
├── python/        ← PyPI: mcp-billing
├── typescript/    ← npm: @tollwicket/sdk
├── sidecar/       ← Docker: tollwicket/sidecar
└── openapi/       ← OpenAPI 3.1 spec, snapshot of the live API
```

The sidecar's local TypeScript dep (`file:../typescript`) is the main reason these live in one repo — the sidecar can build without first publishing the TS SDK to npm.

## License

Apache-2.0. See [LICENSE](./LICENSE).

## Contributing

Issues and PRs welcome. For the platform itself (workers, dashboard, billing infrastructure), the source isn't open — only the SDKs are. If you want a feature in the platform, open an issue here and we'll discuss.

## Links

- Marketing site: [tollwicket.com](https://tollwicket.com)
- Dashboard: [app.tollwicket.com](https://app.tollwicket.com)
- API docs: [tollwicket.com/docs](https://tollwicket.com/docs) (Scalar-rendered OpenAPI)
- Pricing: [tollwicket.com/pricing](https://tollwicket.com/pricing)
