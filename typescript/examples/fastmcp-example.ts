// Example with fastmcp (https://github.com/punkpeye/fastmcp).
//
// Setup:
//   npm install @tollwicket/sdk fastmcp zod
//   export MCP_BILLING_SERVER_ID=<your server uuid>
//   ts-node examples/fastmcp-example.ts

import { FastMCP } from 'fastmcp';
import { z } from 'zod';
import { billedTool } from '@tollwicket/sdk';

const server = new FastMCP({ name: 'demo-billed-server', version: '1.0.0' });

server.addTool({
  name: 'search_docs',
  description: 'Search the docs (paid tool).',
  parameters: z.object({ query: z.string() }),
  execute: billedTool(
    { plan: 'pro', pricePerCall: 0.01 },
    async ({ query }: { query: string }) => `results for: ${query}`,
  ),
});

server.addTool({
  name: 'healthcheck',
  description: 'Free, ungated.',
  parameters: z.object({}),
  execute: async () => 'ok',
});

server.start({ transportType: 'stdio' });
