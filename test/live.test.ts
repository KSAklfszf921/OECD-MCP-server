/**
 * Contract tests against the real OECD API. Skipped unless OECD_LIVE=1
 * (`npm run test:live`). They use about eight requests of OECD's hourly budget.
 */
import { describe, expect, it } from 'vitest';
import { ALIASES } from '../src/aliases.js';
import { loadConfig } from '../src/config.js';
import { OecdService } from '../src/oecd.js';

const live = process.env.OECD_LIVE === '1';
const service = new OecdService({ config: { ...loadConfig(), cacheDir: null } });

describe.skipIf(!live)('OECD API contract', () => {
  it('serves the full catalogue with topics', async () => {
    const data = await service.catalog.load();
    expect(data.source).toBe('oecd');
    expect(data.dataflows.length).toBeGreaterThan(1000);
    expect(data.topics.length).toBeGreaterThan(10);
    expect(data.dataflows.filter((flow) => flow.topics.length > 0).length).toBeGreaterThan(1000);
  }, 120_000);

  it('still has every aliased dataflow', async () => {
    const data = await service.catalog.load();
    const missing = ALIASES.filter((alias) => !data.dataflows.some((flow) => flow.agency === alias.agency && flow.id === alias.id));
    expect(missing.map((alias) => `${alias.alias} -> ${alias.agency},${alias.id}`)).toEqual([]);
  }, 120_000);

  it('describes a structure with available codes and coverage', async () => {
    const structure = await service.getStructure('CLI');
    expect(structure.dimensions.length).toBeGreaterThan(5);
    expect(structure.dimensions[0].codes.length).toBeGreaterThan(10);
    expect(structure.timeRange).toBeDefined();
    expect(structure.observationCount).toBeGreaterThan(1000);
  }, 120_000);

  it('returns labelled observations', async () => {
    const result = await service.queryData({ dataflow: 'CLI', filters: { REF_AREA: ['USA', 'DEU'], FREQ: 'M', MEASURE: 'LI' }, lastNObservations: 2 });
    expect(result.total_observations).toBeGreaterThan(0);
    expect(result.columns).toContain('TIME_PERIOD');
    expect(result.columns).toContain('OBS_VALUE');
    expect(result.labels.REF_AREA).toMatchObject({ USA: 'United States' });
  }, 120_000);

  it('queries a second dataflow through its alias with several countries', async () => {
    const result = await service.queryData({ dataflow: 'UNE_M', filters: { REF_AREA: ['SWE', 'NOR', 'DNK'] }, lastNObservations: 1, limit: 50 });
    expect(result.dataflow.id).toBe('DSD_LFS@DF_IALFS_UNE_M');
    expect(result.total_observations).toBeGreaterThan(0);
    expect(result.returned).toBeLessThanOrEqual(50);
  }, 120_000);

  it('reports an empty selection as zero observations', async () => {
    const result = await service.queryData({ dataflow: 'CLI', filters: { REF_AREA: 'USA', FREQ: 'M', MEASURE: 'LI' }, startPeriod: '1900', endPeriod: '1901' });
    expect(result.total_observations).toBe(0);
  }, 120_000);
});
