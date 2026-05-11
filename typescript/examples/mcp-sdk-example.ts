// Example with the official @modelcontextprotocol/sdk.
//
// Setup:
//   npm install @tollwicket/sdk @modelcontextprotocol/sdk zod
//   export MCP_BILLING_SERVER_ID=<your server uuid from the dashboard>
//   ts-node examples/mcp-sdk-example.ts

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { billedTool } from '@tollwicket/sdk';

const server = new McpServer({
  name: 'demo-billed-server',
  version: '1.0.0',
});

server.tool(
  'search_docs',
  { query: z.string() },
  billedTool(
    { plan: 'pro', pricePerCall: 0.01, dailyQuotaFree: 50 },
    async ({ query }: { query: string }) => ({
      content: [{ type: 'text', text: `results for: ${query}` }],
    }),
  ),
);

server.tool('healthcheck', {}, async () => ({
  content: [{ type: 'text', text: 'ok' }],
}));

const transport = new StdioServerTransport();
await server.connect(transport);
