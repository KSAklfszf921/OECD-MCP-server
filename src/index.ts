#!/usr/bin/env node

/**
 * OECD MCP server entry point.
 *
 *   oecd-mcp            stdio transport (for Claude Desktop, Claude Code, Cursor, …)
 *   oecd-mcp --http     Streamable HTTP transport on PORT (default 3000)
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SERVER_VERSION } from "./config.js";
import { createServer } from "./server.js";

const HELP = `oecd-mcp ${SERVER_VERSION} - MCP server for OECD statistics

Usage:
  oecd-mcp             Run on stdio (default)
  oecd-mcp --http      Run as an HTTP server (Streamable HTTP on /mcp)
  oecd-mcp --version   Print the version
  oecd-mcp --help      Show this help

Environment:
  PORT, HOST                  HTTP port and bind address (default 3000, 127.0.0.1)
  OECD_MCP_ALLOWED_HOSTS      Comma-separated Host headers accepted in HTTP mode
  OECD_MCP_CACHE_DIR          Cache directory, or "off" (default ~/.cache/oecd-mcp)
  OECD_MCP_LOG_LEVEL          debug | info | warn | error (default warn)

Documentation: https://github.com/isakskogstad/OECD-MCP`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(HELP);
    return;
  }
  if (args.includes("--version") || args.includes("-v")) {
    console.log(SERVER_VERSION);
    return;
  }
  if (args.includes("--http")) {
    const { startHttpServer } = await import("./http-server.js");
    await startHttpServer();
    return;
  }

  const server = createServer();
  await server.connect(new StdioServerTransport());
  // Exit when the client goes away instead of lingering as an orphan process.
  process.stdin.on("close", () => process.exit(0));
  // stdout is reserved for the protocol; diagnostics go to stderr.
  console.error(`oecd-mcp ${SERVER_VERSION} running on stdio`);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
