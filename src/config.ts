/**
 * Runtime configuration. Everything is optional and has a sensible default;
 * see the "Configuration" section of the README for the environment variables.
 */

import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

export const SERVER_NAME = "oecd-mcp";
export const SERVER_VERSION: string = pkg.version;

function intEnv(name: string, fallback: number, min = 0): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function resolveCacheDir(): string | null {
  const raw = process.env.OECD_MCP_CACHE_DIR;
  if (raw !== undefined) {
    const value = raw.trim();
    if (["", "off", "none", "false", "0"].includes(value.toLowerCase()))
      return null;
    return value;
  }
  if (process.env.XDG_CACHE_HOME)
    return join(process.env.XDG_CACHE_HOME, "oecd-mcp");
  try {
    return join(homedir(), ".cache", "oecd-mcp");
  } catch {
    return join(tmpdir(), "oecd-mcp-cache");
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface Config {
  baseUrl: string;
  explorerUrl: string;
  /** Directory for the persistent cache, or null to keep the cache in memory only. */
  cacheDir: string | null;
  requestTimeoutMs: number;
  minRequestIntervalMs: number;
  maxRetries: number;
  maxResponseBytes: number;
  /** OECD allows 60 data downloads per hour and IP address. */
  hourlyRequestBudget: number;
  catalogTtlMs: number;
  structureTtlMs: number;
  dataTtlMs: number;
}

export function loadConfig(): Config {
  return {
    baseUrl: (
      process.env.OECD_SDMX_BASE_URL ?? "https://sdmx.oecd.org/public/rest"
    ).replace(/\/+$/, ""),
    explorerUrl: "https://data-explorer.oecd.org/vis",
    cacheDir: resolveCacheDir(),
    requestTimeoutMs: intEnv("OECD_MCP_TIMEOUT_MS", 45_000, 1000),
    minRequestIntervalMs: intEnv("OECD_MCP_MIN_INTERVAL_MS", 500),
    maxRetries: intEnv("OECD_MCP_MAX_RETRIES", 1),
    maxResponseBytes: intEnv("OECD_MCP_MAX_RESPONSE_MB", 25, 1) * 1024 * 1024,
    hourlyRequestBudget: intEnv("OECD_MCP_HOURLY_BUDGET", 60, 1),
    catalogTtlMs: intEnv("OECD_MCP_CATALOG_TTL_HOURS", 24, 0) * HOUR,
    structureTtlMs: intEnv("OECD_MCP_STRUCTURE_TTL_HOURS", 24, 0) * HOUR,
    dataTtlMs: intEnv("OECD_MCP_DATA_TTL_MINUTES", 60, 0) * MINUTE,
  };
}
