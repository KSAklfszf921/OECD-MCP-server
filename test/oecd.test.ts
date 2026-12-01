import { describe, expect, it } from 'vitest';
import { OecdError } from '../src/http-client.js';
import { fixture, testService } from './helpers.js';

const filters = { REF_AREA: ['USA', 'DEU'], FREQ: 'M', MEASURE: 'LI' };

describe('queryData', () => {
  it('returns a compact table with constants and labels', async () => {
    const { service, calls } = testService();
    const result = await service.queryData({ dataflow: 'CLI', filters, lastNObservations: 2 });

    expect(calls.at(-1)).toContain('/data/OECD.SDD.STES,DSD_STES@DF_CLI,/USA+DEU.M.LI......?lastNObservations=2&format=csvfilewithlabels');
    expect(result.total_observations).toBe(16);
    expect(result.returned).toBe(16);
    expect(result.truncated).toBe(false);
    expect(result.columns).toEqual(['REF_AREA', 'ADJUSTMENT', 'TRANSFORMATION', 'TIME_PERIOD', 'OBS_VALUE']);
    expect(result.constants).toMatchObject({ FREQ: 'M (Monthly)', MEASURE: 'LI (Composite leading indicator (CLI))', UNIT_MEASURE: 'IX (Index)' });
    expect(result.constants).not.toHaveProperty('BASE_PER'); // empty attribute
    expect(result.labels.REF_AREA).toEqual({ DEU: 'Germany', USA: 'United States' });
    expect(result.rows.every((row) => typeof row[4] === 'number')).toBe(true);
    expect(result.rows).toContainEqual(['USA', 'TR', 'GY', '2026-05', 3.795799]);
  });

  it('sorts rows by series and then by time', async () => {
    const { service } = testService();
    const { rows } = await service.queryData({ dataflow: 'CLI', filters, lastNObservations: 2 });
    const sorted = [...rows].sort((a, b) => `${a[0]}|${a[1]}|${a[2]}|${a[3]}`.localeCompare(`${b[0]}|${b[1]}|${b[2]}|${b[3]}`));
    expect(rows).toEqual(sorted);
  });

  it('keeps the most recent rows when the result exceeds the limit', async () => {
    const { service } = testService();
    const result = await service.queryData({ dataflow: 'CLI', filters, lastNObservations: 2, limit: 4 });
    expect(result.truncated).toBe(true);
    expect(result.returned).toBe(4);
    expect(result.total_observations).toBe(16);
    expect(result.rows.map((row) => row[result.columns.indexOf('TIME_PERIOD')]).every((period) => period === '2026-10')).toBe(true);
    expect(result.notes.join(' ')).toContain('4 most recent of 16');
  });

  it('limits to the latest observations when no time range is given', async () => {
    const { service, calls } = testService();
    const filtered = await service.queryData({ dataflow: 'CLI', filters });
    expect(calls.at(-1)).toContain('lastNObservations=10');
    expect(filtered.notes.join(' ')).toContain('latest 10 observations');

    await service.queryData({ dataflow: 'CLI' });
    expect(calls.at(-1)).toContain('/all?lastNObservations=1&');
  });

  it('passes periods through and does not add a default limit', async () => {
    const { service, calls } = testService();
    const result = await service.queryData({ dataflow: 'CLI', filters, startPeriod: '2024-01', endPeriod: '2024-12' });
    expect(calls.at(-1)).toContain('?startPeriod=2024-01&endPeriod=2024-12&format=');
    expect(result.explorer_url).toContain('pd=2024-01%2C2024-12');
  });

  it('treats NoRecordsFound as an empty result with guidance', async () => {
    const { service } = testService({ '/data/': { status: 404, body: 'NoRecordsFound' } });
    const result = await service.queryData({ dataflow: 'CLI', filters, startPeriod: '1800', endPeriod: '1801' });
    expect(result.total_observations).toBe(0);
    expect(result.rows).toEqual([]);
    expect(result.notes.join(' ')).toContain('covers 1947-01-01 to 2026-11-30');
  });

  it('reports OECD errors with the dimension order', async () => {
    const { service } = testService({ '/data/': { status: 400, body: 'Semantic error <b>bad</b>' } });
    const error = await service.queryData({ dataflow: 'CLI', filters }).catch((caught) => caught);
    expect(error).toBeInstanceOf(OecdError);
    expect(error.message).toContain('HTTP 400');
    expect(error.message).toContain('Semantic error bad');
    expect(error.hints[0]).toContain('REF_AREA.FREQ.MEASURE');
  });

  it('explains the rate limit on HTTP 429 without retrying', async () => {
    const { service, calls } = testService({ '/data/': { status: 429, body: '' } }, { maxRetries: 3 });
    const error = await service.queryData({ dataflow: 'CLI', filters }).catch((caught) => caught);
    expect(error.status).toBe(429);
    expect(error.hints.join(' ')).toContain('60 downloads per hour');
    expect(calls.filter((url) => url.includes('/data/'))).toHaveLength(1);
  });

  it('retries server errors', async () => {
    const { service, calls } = testService({ '/data/': { status: 502, body: '' } }, { maxRetries: 1 });
    await expect(service.queryData({ dataflow: 'CLI', filters })).rejects.toThrow(/server error/);
    expect(calls.filter((url) => url.includes('/data/'))).toHaveLength(2);
  });

  it('detects a bot-challenge page', async () => {
    const { service } = testService({ '/data/': { body: '<!DOCTYPE html><html><body>Verify you are human</body></html>', contentType: 'text/html' } });
    await expect(service.queryData({ dataflow: 'CLI', filters })).rejects.toThrow(/bot-verification/);
  });

  it('refuses responses over the size limit', async () => {
    const { service } = testService({}, { maxResponseBytes: 1000 });
    const error = await service.catalog.load();
    expect(error.source).toBe('fallback'); // the catalogue itself is over 1 kB here
    const tiny = testService({ '/data/': { body: 'x'.repeat(200_000), contentType: 'text/csv' } }, { maxResponseBytes: 100_000 });
    await expect(tiny.service.queryData({ dataflow: 'CLI', filters })).rejects.toThrow(/larger than/);
  });

  it('caches structures and identical queries', async () => {
    const { service, calls } = testService();
    await service.queryData({ dataflow: 'CLI', filters, lastNObservations: 2 });
    const before = calls.length;
    await service.queryData({ dataflow: 'CLI', filters, lastNObservations: 2 });
    await service.getStructure('DF_CLI');
    expect(calls.length).toBe(before);
    expect(service.http.usage().lastHour).toBe(before);
  });

  it('prefers named filters over a positional filter', async () => {
    const { service } = testService();
    const result = await service.queryData({ dataflow: 'CLI', filters: { REF_AREA: 'USA' }, filter: 'DEU', lastNObservations: 1 });
    expect(result.key).toBe('USA........');
    expect(result.notes.join(' ')).toContain('`filters` was used');
  });

  it('handles a CSV with only a header', async () => {
    const header = fixture('data-cli.csv').split('\n')[0];
    const { service } = testService({ '/data/': { body: `${header}\n`, contentType: 'text/csv' } });
    const result = await service.queryData({ dataflow: 'CLI', filters });
    expect(result.total_observations).toBe(0);
  });
});

describe('explorerUrl', () => {
  it('links to the dataflow with key and period', async () => {
    const { service } = testService();
    const structure = await service.getStructure('CLI');
    expect(service.explorerUrl(structure)).toBe(
      'https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_STES%40DF_CLI&df[ag]=OECD.SDD.STES&df[vs]=4.1&to[TIME_PERIOD]=false'
    );
    expect(service.explorerUrl(structure, { key: 'USA.M.LI......', lastNObservations: 5 })).toContain('dq=USA.M.LI......&lom=LASTNOBSERVATIONS&lo=5');
  });
});

describe('getStructure', () => {
  it('reports dataflows that OECD does not have', async () => {
    const { service } = testService();
    await expect(service.getStructure('OECD.X,DSD_A@DF_B')).rejects.toThrow(/has no dataflow/);
  });
});
