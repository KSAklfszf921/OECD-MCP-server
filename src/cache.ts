/**
 * Small TTL cache with an optional on-disk layer.
 *
 * OECD limits API access to 60 downloads per hour and IP address, and a stdio
 * MCP server is restarted for every client session. Persisting the dataset
 * catalogue, structures and recent query results on disk keeps repeated
 * sessions from spending that budget on data that rarely changes.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { log } from "./logger.js";

interface Entry<T> {
  storedAt: number;
  value: T;
}

export interface CacheHit<T> {
  value: T;
  /** True when the entry is older than the requested TTL. */
  stale: boolean;
  ageMs: number;
}

export class TtlCache {
  private memory = new Map<string, Entry<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();
  private dirReady: Promise<boolean> | null = null;

  constructor(
    private readonly dir: string | null,
    private readonly maxMemoryEntries = 200,
  ) {}

  private file(key: string): string {
    return join(
      this.dir as string,
      `${createHash("sha1").update(key).digest("hex")}.json`,
    );
  }

  private ensureDir(): Promise<boolean> {
    if (!this.dir) return Promise.resolve(false);
    this.dirReady ??= mkdir(this.dir, { recursive: true }).then(
      () => true,
      (error) => {
        log("warn", `Disk cache disabled (${this.dir})`, error);
        return false;
      },
    );
    return this.dirReady;
  }

  async get<T>(key: string, ttlMs: number): Promise<CacheHit<T> | undefined> {
    let entry = this.memory.get(key) as Entry<T> | undefined;
    if (!entry && (await this.ensureDir())) {
      try {
        const parsed = JSON.parse(
          await readFile(this.file(key), "utf8"),
        ) as Entry<T>;
        if (typeof parsed?.storedAt === "number" && "value" in parsed) {
          entry = parsed;
          this.remember(key, entry);
        }
      } catch {
        // Missing or unreadable cache file: treat as a miss.
      }
    }
    if (!entry) return undefined;
    const ageMs = Date.now() - entry.storedAt;
    return { value: entry.value, stale: ageMs > ttlMs, ageMs };
  }

  async set<T>(key: string, value: T, persist = true): Promise<void> {
    const entry: Entry<T> = { storedAt: Date.now(), value };
    this.remember(key, entry);
    if (persist && (await this.ensureDir())) {
      try {
        await writeFile(this.file(key), JSON.stringify(entry), "utf8");
      } catch (error) {
        log("debug", "Could not write cache file", error);
      }
    }
  }

  private remember(key: string, entry: Entry<unknown>): void {
    this.memory.delete(key);
    this.memory.set(key, entry);
    while (this.memory.size > this.maxMemoryEntries) {
      const oldest = this.memory.keys().next().value;
      if (oldest === undefined) break;
      this.memory.delete(oldest);
    }
  }

  /**
   * Return a fresh cached value, or run `load` (deduplicating concurrent
   * callers). If loading fails and a stale value exists, the stale value is
   * served instead so a temporary OECD outage does not break the server.
   */
  async wrap<T>(
    key: string,
    ttlMs: number,
    load: () => Promise<T>,
    options: { persist?: boolean } = {},
  ): Promise<T> {
    const hit = await this.get<T>(key, ttlMs);
    if (hit && !hit.stale) return hit.value;

    const running = this.inflight.get(key) as Promise<T> | undefined;
    if (running) return running;

    const promise = (async () => {
      try {
        const value = await load();
        await this.set(key, value, options.persist ?? true);
        return value;
      } catch (error) {
        if (hit) {
          log("warn", `Serving stale cache for ${key}`, error);
          return hit.value;
        }
        throw error;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }
}
