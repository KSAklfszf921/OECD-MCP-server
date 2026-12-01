import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Config } from '../src/config.js';
import { OecdService } from '../src/oecd.js';

export function fixture(name: string): string {
  return readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');
}

export const testConfig: Config = {
  baseUrl: 'https://sdmx.test/rest',
  explorerUrl: 'https://data-explorer.oecd.org/vis',
  cacheDir: null,
  requestTimeoutMs: 5000,
  minRequestIntervalMs: 0,
  maxRetries: 0,
  maxResponseBytes: 5 * 1024 * 1024,
  hourlyRequestBudget: 60,
  catalogTtlMs: 3_600_000,
  structureTtlMs: 3_600_000,
  dataTtlMs: 3_600_000,
};

export interface Route {
  status?: number;
  body: string;
  contentType?: string;
}

/**
 * A fetch replacement that serves the fixtures. `overrides` maps a substring
 * of the URL to a response and takes precedence over the defaults.
 */
export function fakeFetch(overrides: Record<string, Route> = {}) {
  const calls: string[] = [];
  const defaults: Record<string, Route> = {
    '/dataflow/all': { body: fixture('dataflows.json') },
    '/categoryscheme/': { body: fixture('categoryscheme.json') },
    '/categorisation/all': { body: fixture('categorisations.json') },
    '/dataflow/OECD.SDD.STES/DSD_STES%40DF_CLI/': { body: fixture('structure-cli.json') },
    '/data/OECD.SDD.STES,DSD_STES@DF_CLI,/': { body: fixture('data-cli.csv'), contentType: 'text/csv' },
  };
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const routes = { ...defaults, ...overrides };
    const match = [...Object.keys(overrides), ...Object.keys(defaults)].find((key) => url.includes(key));
    const route = match ? routes[match] : { status: 404, body: 'Not found' };
    return new Response(route.body, {
      status: route.status ?? 200,
      headers: { 'content-type': route.contentType ?? 'application/json' },
    });
  }) as typeof fetch;
  return { impl, calls };
}

export function testService(overrides: Record<string, Route> = {}, config: Partial<Config> = {}) {
  const fake = fakeFetch(overrides);
  const service = new OecdService({ config: { ...testConfig, ...config }, fetchImpl: fake.impl });
  return { service, calls: fake.calls };
}
