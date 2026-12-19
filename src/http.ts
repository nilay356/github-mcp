/**
 * Optional Streamable HTTP transport (run with --http).
 * Same pattern as the notes MCP.
 */

import { randomUUID } from "node:crypto";
import os from "node:os";
import type { Request, Response } from "express";

import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";

import { createServer, SERVER_INFO } from "./server.js";

export interface HttpServerOptions {
  host?: string;
  port: number;
  allowedHosts?: string[];
}

export function startHttpServer(token: string | undefined, options: HttpServerOptions): void {
  const { host, port, allowedHosts = [] } = options;

  const localOnly = !host || ["127.0.0.1", "localhost", "[::1]"].includes(host);
  const app = createMcpExpressApp({
    host,
    allowedHosts: localOnly ? undefined : computeAllowedHosts(allowedHosts),
  });

  const transports = new Map<string, StreamableHTTPServerTransport>();

  const postHandler = async (req: Request, res: Response): Promise<void> => {
    const sessionId = req.header("mcp-session-id");
    try {
      let transport = sessionId ? transports.get(sessionId) : undefined;
      if (!transport) {
        if (sessionId || !isInitializeRequest(req.body)) {
          res.status(400).json({
            jsonrpc: "2.0",
            error: { code: -32000, message: "Bad Request: missing or unknown session ID" },
            id: null,
          });
          return;
        }
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => {
            transports.set(sid, transport!);
          },
        });
        transport.onclose = () => {
          if (transport?.sessionId) transports.delete(transport.sessionId);
        };
        const server = createServer(token);
        await server.connect(transport);
      }
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("Error handling MCP POST:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  };

  const getHandler = async (req: Request, res: Response): Promise<void> => {
    const sessionId = req.header("mcp-session-id");
    const transport = sessionId ? transports.get(sessionId) : undefined;
    if (!sessionId || !transport) {
      res.status(400).send("Invalid or missing session ID");
      return;
    }
    try { await transport.handleRequest(req, res); }
    catch (err) { console.error("Error handling MCP GET:", err); }
  };

  const deleteHandler = async (req: Request, res: Response): Promise<void> => {
    const sessionId = req.header("mcp-session-id");
    const transport = sessionId ? transports.get(sessionId) : undefined;
    if (!sessionId || !transport) {
      res.status(400).send("Invalid or missing session ID");
      return;
    }
    try { await transport.handleRequest(req, res); }
    catch (err) { console.error("Error handling MCP DELETE:", err); }
  };

  app.post("/mcp", postHandler);
  app.get("/mcp", getHandler);
  app.delete("/mcp", deleteHandler);

  const onListen = (): void => {
    console.log(`${SERVER_INFO.name} v${SERVER_INFO.version} (Streamable HTTP) listening:`);
    console.log(`  local:  http://127.0.0.1:${port}/mcp`);
    if (!localOnly) {
      for (const addr of lanAddresses()) {
        console.log(`  lan:    http://${addr}:${port}/mcp`);
      }
      console.log("  note:   the MCP endpoint is unauthenticated — only expose it on networks you trust.");
    }
  };
  if (host) { app.listen(port, host, onListen); }
  else { app.listen(port, onListen); }
}

function computeAllowedHosts(extra: string[]): string[] {
  const hosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos ?? []) {
      if (!info.address) continue;
      hosts.add(info.family === "IPv6" ? `[${info.address}]` : info.address);
    }
  }
  for (const h of extra) hosts.add(h);
  return [...hosts];
}

function lanAddresses(): string[] {
  const out: string[] = [];
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos ?? []) {
      if (!info.address || info.internal) continue;
      const addr = info.family === "IPv6" ? `[${info.address}]` : info.address;
      if (!out.includes(addr)) out.push(addr);
    }
  }
  return out;
}
