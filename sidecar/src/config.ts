// Loads + validates the sidecar's YAML config.
//
// Schema (tollwicket.yaml):
//   server_id: <uuid>          # Your MCP server id (from the Tollwicket dashboard)
//   upstream: http://...       # Where to forward allowed tool calls
//   port: 8080                 # Sidecar listens here (optional; default 8080)
//   tollwicket_api_url: ...    # Override (optional; default https://auth.tollwicket.com)
//
//   tools:                     # Per-tool config. Tools NOT listed are passed through ungated.
//     search_docs:
//       plan: pro
//       price_per_call: 0.01
//     premium_lookup:
//       plan: pro
//       price_per_call: 0.05
//
//   default_tool:              # OPTIONAL: gate every tool with these defaults too
//     plan: free
//     price_per_call: 0

import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

export interface ToolConfig {
  plan?: string;
  price_per_call: number;
}

export interface SidecarConfig {
  server_id: string;
  upstream: string;
  port: number;
  tollwicket_api_url: string;
  tools: Record<string, ToolConfig>;
  default_tool: ToolConfig | null;
}

export function loadConfig(path: string): SidecarConfig {
  const raw = readFileSync(path, 'utf8');
  const parsed = parse(raw) as Record<string, unknown>;

  if (typeof parsed.server_id !== 'string' || !parsed.server_id) {
    throw new Error('config: server_id is required');
  }
  if (typeof parsed.upstream !== 'string' || !parsed.upstream) {
    throw new Error('config: upstream is required');
  }

  const tools: Record<string, ToolConfig> = {};
  const rawTools = (parsed.tools as Record<string, Record<string, unknown>> | undefined) ?? {};
  for (const [name, t] of Object.entries(rawTools)) {
    if (typeof t.price_per_call !== 'number') {
      throw new Error(`config: tools.${name}.price_per_call must be a number`);
    }
    tools[name] = {
      plan: typeof t.plan === 'string' ? t.plan : undefined,
      price_per_call: t.price_per_call,
    };
  }

  let defaultTool: ToolConfig | null = null;
  if (parsed.default_tool && typeof parsed.default_tool === 'object') {
    const d = parsed.default_tool as Record<string, unknown>;
    if (typeof d.price_per_call !== 'number') {
      throw new Error('config: default_tool.price_per_call must be a number');
    }
    defaultTool = {
      plan: typeof d.plan === 'string' ? d.plan : undefined,
      price_per_call: d.price_per_call,
    };
  }

  return {
    server_id: parsed.server_id,
    upstream: parsed.upstream.replace(/\/$/, ''),
    port: typeof parsed.port === 'number' ? parsed.port : 8080,
    tollwicket_api_url:
      typeof parsed.tollwicket_api_url === 'string'
        ? parsed.tollwicket_api_url.replace(/\/$/, '')
        : 'https://auth.tollwicket.com',
    tools,
    default_tool: defaultTool,
  };
}
