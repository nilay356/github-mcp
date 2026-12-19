#!/usr/bin/env node
/**
 * Entry point for github-mcp.
 *
 * Usage (stdio, default):
 *   node dist/index.js
 *
 * Or over HTTP:
 *   node dist/index.js --http [--port 3000]
 *
 * GITHUB_TOKEN is optional: public repos work without it (60 req/hour),
 * a token raises limits (5000 req/hour) and enables private repos.
 * Get one at https://github.com/settings/tokens.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createServer, SERVER_INFO, resolveToken } from "./server.js";
import { startHttpServer } from "./http.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { http: boolean; port: number; host?: string; allowedHosts: string[] } {
  let http = false;
  let port = 3000;
  let host: string | undefined;
  const allowedHosts: string[] = [];
  const take = (i: number, flag: string): string => {
    if (i + 1 >= argv.length) throw new Error(`Missing value for ${flag}`);
    return argv[i + 1]!;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--http") { http = true; }
    else if (arg === "--port") { port = Number(take(i, "--port")); i++; }
    else if (arg === "--host") { host = take(i, "--host"); i++; }
    else if (arg === "--allowed-host") { allowedHosts.push(take(i, "--allowed-host")); i++; }
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          `${SERVER_INFO.name} v${SERVER_INFO.version}`,
          "",
          "Usage:",
          "  node dist/index.js                 # stdio transport (for OpenCode, Claude Desktop, etc.)",
          "  node dist/index.js --http          # Streamable HTTP on 127.0.0.1:3000",
          "",
          "HTTP options:",
          "  --port <n>           port number (default 3000)",
          "  --host <addr>        bind address (default localhost)",
          "  --allowed-host <h>   extra allowed Host header hostname (repeatable)",
          "",
          "Optional:",
          "  GITHUB_TOKEN   GitHub personal access token for higher rate limits and private repos",
          "                 (https://github.com/settings/tokens). Not required for public repos.",
        ].join("\n")
      );
      process.exit(0);
    }
  }
  if (Number.isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid --port value: ${port}`);
  }
  return { http, port, host, allowedHosts };
}

async function main(): Promise<void> {
  // Token is optional — do not fail when missing.
  const token = resolveToken();
  const { http, port, host, allowedHosts } = parseArgs(process.argv.slice(2));

  if (http) {
    startHttpServer(token, { host, port, allowedHosts });
    return;
  }

  const server = createServer(token);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${SERVER_INFO.name} v${SERVER_INFO.version} ready (stdio).`);
}

main().catch((err) => {
  console.error("Fatal error:", err.message);
  process.exit(1);
});
