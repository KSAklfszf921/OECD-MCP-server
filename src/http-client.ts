/**
 * HTTP access to the OECD SDMX REST API (https://sdmx.oecd.org/public/rest).
 *
 * Handles what every caller needs: request spacing, a rolling hourly budget
 * that mirrors OECD's published rate limit, timeouts, retries with backoff for
 * transient failures and a cap on the response size.
 */

import type { Config } from "./config.js";
import { SERVER_VERSION } from "./config.js";
import { log } from "./logger.js";

export const ACCEPT_STRUCTURE_JSON =
  "application/vnd.sdmx.structure+json; charset=utf-8; version=1.0";
/**
 * Data is requested with `format=csvfilewithlabels` in the URL. Sending the
 * SDMX-CSV media type in the Accept header as well makes sdmx.oecd.org answer
 * HTTP 500 for some queries (seen with multi-value keys), so accept anything.
 */
export const ACCEPT_ANY = "*/*";

/** An error whose message is safe and useful to show to the model as-is. */
export class OecdError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly hints: string[] = [],
  ) {
    super(message);
    this.name = "OecdError";
  }
}

export interface HttpResponse {
  status: number;
  body: string;
  url: string;
}

type FetchLike = typeof fetch;

const HOUR_MS = 60 * 60 * 1000;

export class OecdHttpClient {
  private queue: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;
  private requestLog: number[] = [];

  constructor(
    private readonly config: Config,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  /** Requests sent to OECD during the last hour and the configured budget. */
  usage(): { lastHour: number; budget: number } {
    const cutoff = Date.now() - HOUR_MS;
    this.requestLog = this.requestLog.filter((t) => t > cutoff);
    return {
      lastHour: this.requestLog.length,
      budget: this.config.hourlyRequestBudget,
    };
  }

  private async waitForSlot(): Promise<void> {
    const next = this.queue.then(async () => {
      const wait =
        this.lastRequestAt + this.config.minRequestIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastRequestAt = Date.now();
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /**
   * GET a path relative to the SDMX base URL. Resolves for any HTTP status
   * below 500 other than 429; callers decide how to interpret 4xx responses.
   */
  async get(path: string, accept: string): Promise<HttpResponse> {
    const url = `${this.config.baseUrl}${path}`;
    let lastError: OecdError | undefined;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      if (attempt > 0) await sleep(Math.min(1000 * 2 ** (attempt - 1), 8000));
      await this.waitForSlot();
      this.requestLog.push(Date.now());
      log("debug", `GET ${url}`);

      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          headers: {
            Accept: accept,
            "User-Agent": `oecd-mcp/${SERVER_VERSION}`,
          },
          signal: AbortSignal.timeout(this.config.requestTimeoutMs),
        });
      } catch (error) {
        const timedOut =
          error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "AbortError");
        lastError = new OecdError(
          timedOut
            ? `The OECD API did not answer within ${Math.round(this.config.requestTimeoutMs / 1000)} seconds.`
            : `Could not reach the OECD API (${error instanceof Error ? error.message : String(error)}).`,
          undefined,
          timedOut
            ? [
                "Narrow the query: add filters, a start_period or a smaller last_n_observations.",
              ]
            : [
                "Check the network connection. OECD blocks requests from VPNs and anonymised networks.",
              ],
        );
        log("warn", lastError.message);
        // A timeout usually means the query is too heavy; repeating it would
        // only spend more of the hourly budget.
        if (timedOut) throw lastError;
        continue;
      }

      if (response.status === 429) {
        await response.body?.cancel().catch(() => undefined);
        const { lastHour, budget } = this.usage();
        // Retrying only digs deeper into an hourly limit, so fail fast.
        throw new OecdError(
          "The OECD API rate limit was reached (HTTP 429).",
          429,
          [
            `OECD allows ${budget} downloads per hour and IP address; this server has sent ${lastHour} in the last hour (other programs on the same address count too).`,
            "Wait before querying again, and prefer one consolidated query over several small ones.",
            "Results already fetched are cached and can be requested again without using the budget.",
          ],
        );
      }

      if (response.status >= 500) {
        await response.body?.cancel().catch(() => undefined);
        lastError = new OecdError(
          `The OECD API returned a server error (HTTP ${response.status}).`,
          response.status,
          [
            "This is usually temporary. OECD also answers with server errors when an IP address is close to its hourly rate limit, so wait a few minutes before trying again.",
          ],
        );
        log("warn", lastError.message);
        continue;
      }

      const body = await this.readBody(response);
      if (looksLikeBotChallenge(response, body)) {
        throw new OecdError(
          "The OECD API answered with a bot-verification page instead of data.",
          response.status,
          [
            "OECD challenges IP addresses with many automated requests and blocks VPNs. Wait an hour or use another network.",
          ],
        );
      }
      return { status: response.status, body, url };
    }

    throw lastError ?? new OecdError("The OECD API request failed.");
  }

  private async readBody(response: Response): Promise<string> {
    const limit = this.config.maxResponseBytes;
    const tooLarge = () =>
      new OecdError(
        `The OECD response is larger than ${Math.round(limit / 1024 / 1024)} MB and was not downloaded.`,
        undefined,
        [
          "Narrow the query: select fewer dimension values, add start_period/end_period or lower last_n_observations.",
        ],
      );

    if (Number(response.headers.get("content-length") ?? 0) > limit) {
      await response.body?.cancel().catch(() => undefined);
      throw tooLarge();
    }
    if (!response.body) return response.text();

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > limit) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
}

function looksLikeBotChallenge(response: Response, body: string): boolean {
  const type = response.headers.get("content-type") ?? "";
  return type.includes("text/html") && /<html/i.test(body.slice(0, 2000));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
