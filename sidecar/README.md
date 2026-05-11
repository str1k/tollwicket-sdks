# @tollwicket/sidecar

Tollwicket sidecar proxy. Gate any existing MCP server with one YAML config file. **Zero code changes** to your MCP server.

For when:
- Your MCP server is in a language without an SDK (Go, Rust, Ruby, PHP, etc.)
- Your team uses a polyglot stack
- You can't or don't want to modify the upstream MCP server

For everyone else, the [native SDKs](../sdk-python) ([TS](../sdk-typescript)) are still the easier path.

## How it works

```
MCP client (Claude/Cursor/...)
    │ Bearer JWT
    ▼
[ Tollwicket sidecar ] ← gates each tool call against /v1/entitlement
    │ forwards if allowed
    ▼
your existing MCP server
```

Customers point at the sidecar URL. Sidecar passes through everything except gated tool calls, where it checks the user's entitlement and meters successful calls.

## Quick start

### 1. Write `tollwicket.yaml`

```yaml
server_id: "your-server-uuid-from-the-dashboard"
upstream: "http://my-mcp-server:3000/mcp"
port: 8080

tools:
  search_docs:
    plan: pro
    price_per_call: 0.01
  premium_lookup:
    plan: pro
    price_per_call: 0.05
```

Tools NOT listed pass through ungated. To gate everything (including tools you didn't list), add a `default_tool:` block.

### 2. Run

```bash
# Docker (recommended)
docker run -p 8080:8080 -v $(pwd)/tollwicket.yaml:/config.yaml:ro \
  tollwicket/sidecar:latest
```

Or with docker-compose alongside your MCP server — see [`docker-compose.example.yml`](./docker-compose.example.yml).

### 3. Point your customers at port 8080

Whatever URL they were using for your MCP server, replace it with the sidecar URL. They get the same MCP experience; you get billing on the gated tools.

## Local dev (without Docker)

```bash
cd sdk-typescript && npm install && npm run build
cd ../sidecar && npm install
TOLLWICKET_CONFIG=./tollwicket.yaml npm run dev
```

## Limitations (v1)

- HTTP/JSON-RPC transport only. Stdio MCP servers need a different wrapper (planned v1.1).
- Tool name comes from `tools/call`'s `params.name`. Custom transports that don't follow this convention won't be gated.
- Streaming responses (SSE) are not buffered — they pass through, but metering happens on initial response only.
- Per-tool prices override the SDK decorator's prices. The sidecar's config is authoritative.

## Pricing

The sidecar is open-source (Apache-2.0). You only pay Tollwicket's tier fee based on your customer revenue. [Pricing →](https://tollwicket.com/pricing)
