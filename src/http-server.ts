/**
 * Streamable HTTP transport, for hosting the server remotely or sharing it
 * between several clients. Stateless: every POST /mcp is self-contained.
 */

import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Express, Request, Response } from "express";
import type { Server } from "node:http";
import { pathToFileURL } from "node:url";
import { SERVER_NAME, SERVER_VERSION } from "./config.js";
import { log } from "./logger.js";
import { OecdService } from "./oecd.js";
import { createServer } from "./server.js";

export interface HttpOptions {
  host?: string;
  port?: number;
  allowedHosts?: string[];
  service?: OecdService;
}

function methodNotAllowed(_req: Request, res: Response): void {
  res
    .status(405)
    .set("Allow", "POST")
    .json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message:
          "Method not allowed. This server is stateless: send JSON-RPC requests with POST /mcp.",
      },
      id: null,
    });
}

export function createApp(options: HttpOptions = {}): Express {
  const host = options.host ?? "127.0.0.1";
  // One service for all requests so that the cache and the OECD rate budget are shared.
  const service = options.service ?? new OecdService();
  const app = createMcpExpressApp({ host, allowedHosts: options.allowedHosts });

  // The data is public and the server is read-only, so any origin may call it.
  app.use((req, res, next) => {
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
      "Access-Control-Expose-Headers": "Mcp-Session-Id",
    });
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/", (_req, res) => {
    res.json({
      name: SERVER_NAME,
      version: SERVER_VERSION,
      description: "Model Context Protocol server for OECD statistics",
      transport: "Streamable HTTP",
      endpoints: { mcp: "POST /mcp", health: "GET /health" },
      documentation: "https://github.com/isakskogstad/OECD-MCP",
    });
  });

  app.get("/health", (_req, res) => {
    const usage = service.http.usage();
    res.json({
      status: "ok",
      name: SERVER_NAME,
      version: SERVER_VERSION,
      oecd_requests_last_hour: usage.lastHour,
      oecd_hourly_budget: usage.budget,
    });
  });

  app.post("/mcp", async (req, res) => {
    const server = createServer(service);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      log("error", "Error handling MCP request", error);
      if (!res.headersSent) {
        res
          .status(500)
          .json({
            jsonrpc: "2.0",
            error: { code: -32603, message: "Internal server error" },
            id: null,
          });
      }
    }
  });
  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);

  return app;
}

export function startHttpServer(options: HttpOptions = {}): Promise<Server> {
  const host = options.host ?? process.env.HOST ?? "127.0.0.1";
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "3000", 10);
  const allowedHosts =
    options.allowedHosts ??
    process.env.OECD_MCP_ALLOWED_HOSTS?.split(",")
      .map((value) => value.trim())
      .filter(Boolean);

  const app = createApp({ ...options, host, allowedHosts });
  return new Promise((resolve, reject) => {
    const listener = app.listen(port, host, () => {
      console.error(
        `oecd-mcp ${SERVER_VERSION} listening on http://${host}:${port}/mcp`,
      );
      resolve(listener);
    });
    listener.on("error", reject);
  });
}

// Allow `node dist/http-server.js` in addition to `oecd-mcp --http`.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startHttpServer().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
  });
}
