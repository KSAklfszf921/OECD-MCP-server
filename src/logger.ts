/**
 * Logging goes to stderr only. On the stdio transport stdout carries the
 * JSON-RPC stream, so a single stray console.log corrupts the protocol.
 */

type Level = "debug" | "info" | "warn" | "error";

const ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function threshold(): number {
  const raw = (process.env.OECD_MCP_LOG_LEVEL ?? "warn").toLowerCase() as Level;
  return ORDER[raw] ?? ORDER.warn;
}

export function log(level: Level, message: string, detail?: unknown): void {
  if (ORDER[level] < threshold()) return;
  const suffix =
    detail === undefined
      ? ""
      : ` ${detail instanceof Error ? detail.message : JSON.stringify(detail)}`;
  process.stderr.write(`[oecd-mcp] ${level}: ${message}${suffix}\n`);
}
