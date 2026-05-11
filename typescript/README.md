# @tollwicket/sdk

TypeScript SDK for [Tollwicket](https://tollwicket.com) — billing for MCP servers.

```bash
npm install @tollwicket/sdk
# or pnpm add @tollwicket/sdk / yarn add @tollwicket/sdk / bun add @tollwicket/sdk
```

## Quick start

```ts
import { billedTool } from '@tollwicket/sdk';

server.tool(
  'search_docs',
  { query: z.string() },
  billedTool(
    { plan: 'pro', pricePerCall: 0.01, dailyQuotaFree: 100 },
    async ({ query }) => await yourSearch(query),
  ),
);
```

That's the entire integration. Auth, plan gating, quota enforcement, metering, and Stripe payouts handled by the platform.

## Configuration

| Env var | Default | Notes |
|---|---|---|
| `MCP_BILLING_API_URL` | `https://auth.tollwicket.com` | Override for self-hosted/staging |
| `MCP_BILLING_SERVER_ID` | (required) | Your MCP server's UUID — issued at signup |
| `MCP_BILLING_TIMEOUT_MS` | `5000` | Request timeout |
| `MCP_BILLING_FAIL_OPEN` | `false` | If `true`, allow calls when platform is unreachable |

Or programmatically:

```ts
import { configure } from '@tollwicket/sdk';

configure({ serverId: 'srv_xxx', failOpen: false });
```

## Works in

- Node.js ≥18, Deno, Bun
- Cloudflare Workers, Vercel Edge Runtime
- Any runtime with `fetch` and `crypto.subtle`

Compatible with:
- The official [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/sdk)
- [`fastmcp`](https://github.com/punkpeye/fastmcp)
- Custom MCP transports (provide bearer via `tokenStore` AsyncLocalStorage)

## How errors surface

When a call is denied, we throw an MCP-compliant error. The MCP runtime returns it to the client (Claude/Cursor/etc.) as a JSON-RPC error with a checkout URL the user can open:

```ts
try {
  await server.callTool('search_docs', { query: 'x' });
} catch (e) {
  if (e instanceof PaymentRequired) {
    // e.data.checkoutUrl → https://pay.tollwicket.com/<your-server>
  }
}
```

## Pricing

Free for hobby projects. Plans from $39/mo when your project grows. You always keep 100% of customer payments — they pay your Stripe directly.

[Full pricing →](https://tollwicket.com/pricing)
