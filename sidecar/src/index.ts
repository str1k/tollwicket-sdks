#!/usr/bin/env node
// Tollwicket sidecar entry point.
// Reads CONFIG path from arg[0] or TOLLWICKET_CONFIG env (default: /config.yaml).

import { loadConfig } from './config.js';
import { startServer } from './server.js';

const path =
  process.argv[2] ?? process.env.TOLLWICKET_CONFIG ?? '/config.yaml';

let config;
try {
  config = loadConfig(path);
} catch (err) {
  // eslint-disable-next-line no-console
  console.error(`[sidecar] config error in ${path}: ${(err as Error).message}`);
  process.exit(2);
}

startServer(config);
