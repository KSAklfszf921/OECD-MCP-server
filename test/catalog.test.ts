import { describe, expect, it } from 'vitest';
import { OecdError } from '../src/http-client.js';
import { testService } from './helpers.js';

describe('Catalog', () => {
  it('loads dataflows with topics and aliases from OECD', async () => {
    const { service, calls } = testService();
    const data = await service.catalog.load();
    expect(data.source).toBe('oecd');
    expect(data.dataflows).toHaveLength(10);
    const cli = data.dataflows.find((flow) => flow.id === 'DSD_STES@DF_CLI');
    expect(cli).toMatchObject({ agency: 'OECD.SDD.STES', alias: 'CLI', topics: ['ECO'] });
    expect(cli?.description).not.toContain('<');
    await service.catalog.load();
    expect(calls).toHaveLength(3); // dataflows, category scheme, categorisations - then cached
  });

  it('falls back to the built-in list when OECD is unreachable', async () => {
    const { service } = testService({ '/dataflow/all': { status: 503, body: 'down' } });
    const data = await service.catalog.load();
    expect(data.source).toBe('fallback');
    expect(data.dataflows.some((flow) => flow.alias === 'QNA')).toBe(true);
  });

  it('still loads when topics are unavailable', async () => {
    const { service } = testService({ '/categorisation/all': { status: 500, body: 'x' } });
    const data = await service.catalog.load();
    expect(data.source).toBe('oecd');
    expect(data.dataflows).toHaveLength(10);
  });

  describe('search', () => {
    it('ranks title matches first', async () => {
      const { service } = testService();
      const found = await service.catalog.search('leading indicators', { limit: 5 });
      expect(found.results[0].dataflow.id).toBe('DSD_STES@DF_CLI');
    });

    it('requires all keywords and understands plurals', async () => {
      const { service } = testService();
      const found = await service.catalog.search('house prices', { limit: 5 });
      expect(found.partial).toBe(false);
      expect(found.results.map((result) => result.dataflow.id)).toEqual(['DSD_RHPI@DF_RHPI_ALL']);
    });

    it('uses synonyms', async () => {
      const { service } = testService();
      expect((await service.catalog.search('inflation', { limit: 3 })).results[0].dataflow.id).toBe('DSD_PRICES@DF_PRICES_ALL');
      expect((await service.catalog.search('health spending', { limit: 3 })).results[0].dataflow.id).toBe('DSD_SHA@DF_SHA');
      expect((await service.catalog.search('GDP', { limit: 3 })).results[0].dataflow.id).toBe('DSD_NAMAIN1@DF_QNA');
    });

    it('filters by category and rejects unknown categories', async () => {
      const { service } = testService();
      const found = await service.catalog.search('life expectancy', { limit: 5, category: 'hea' });
      expect(found.results.map((result) => result.dataflow.id)).toEqual(['DSD_HEALTH_STAT@DF_LE']);
      await expect(service.catalog.search('x1', { limit: 5, category: 'NOPE' })).rejects.toThrow(/Unknown category/);
    });

    it('returns partial matches when no dataflow has every keyword', async () => {
      const { service } = testService();
      const found = await service.catalog.search('unemployment zzzz', { limit: 5 });
      expect(found.partial).toBe(true);
      expect(found.results[0].dataflow.id).toBe('DSD_LFS@DF_IALFS_UNE_M');
    });
  });

  describe('resolve', () => {
    it('accepts aliases, full IDs, short IDs and explicit references', async () => {
      const { service } = testService();
      for (const reference of ['CLI', 'cli', 'MEI', 'DSD_STES@DF_CLI', 'dsd_stes@df_cli', 'DF_CLI', 'OECD.SDD.STES,DSD_STES@DF_CLI,4.1', 'OECD.SDD.STES:DSD_STES@DF_CLI(4.1)']) {
        expect((await service.catalog.resolve(reference)).id, reference).toBe('DSD_STES@DF_CLI');
      }
    });

    it('trusts explicit references that are not in the catalogue', async () => {
      const { service } = testService();
      expect(await service.catalog.resolve('OECD.X,DSD_A@DF_B')).toMatchObject({ agency: 'OECD.X', id: 'DSD_A@DF_B' });
    });

    it('reports ambiguous short IDs with candidates', async () => {
      const { service } = testService();
      const error = await service.catalog.resolve('DF_GHG').catch((caught) => caught);
      expect(error).toBeInstanceOf(OecdError);
      expect(error.hints.join(' ')).toContain('DSD_REG_CLIM@DF_GHG');
    });

    it('suggests alternatives for unknown dataflows', async () => {
      const { service } = testService();
      const error = await service.catalog.resolve('life_expectancy').catch((caught) => caught);
      expect(error.message).toContain('Unknown dataflow');
      expect(error.hints.join(' ')).toContain('DSD_HEALTH_STAT@DF_LE');
    });
  });

  it('lists categories with dataflow counts and pages through dataflows', async () => {
    const { service } = testService();
    const topics = await service.catalog.topics();
    expect(topics.find((topic) => topic.id === 'HEA')?.dataflowCount).toBeGreaterThan(0);
    const page = await service.catalog.list({ limit: 4, offset: 8 });
    expect(page.total).toBe(10);
    expect(page.dataflows).toHaveLength(2);
  });
});
