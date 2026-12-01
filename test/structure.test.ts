import { describe, expect, it } from 'vitest';
import { buildKeyFromFilters, keyTemplate, normalizeKey, parseStructure, type DataStructure } from '../src/structure.js';
import { fixture } from './helpers.js';

const fallback = { agency: 'OECD.SDD.STES', id: 'DSD_STES@DF_CLI', version: '', name: 'CLI', description: '', topics: [], subtopics: [] };
const structure: DataStructure = parseStructure(JSON.parse(fixture('structure-cli.json')), fallback);

describe('parseStructure', () => {
  it('reads dimensions in key order with names', () => {
    expect(structure.dimensions.map((dimension) => dimension.id)).toEqual([
      'REF_AREA', 'FREQ', 'MEASURE', 'UNIT_MEASURE', 'ACTIVITY', 'ADJUSTMENT', 'TRANSFORMATION', 'TIME_HORIZ', 'METHODOLOGY',
    ]);
    expect(structure.dimensions[0]).toMatchObject({ name: 'Reference area', position: 1 });
    expect(keyTemplate(structure)).toBe('{REF_AREA}.{FREQ}.{MEASURE}.{UNIT_MEASURE}.{ACTIVITY}.{ADJUSTMENT}.{TRANSFORMATION}.{TIME_HORIZ}.{METHODOLOGY}');
  });

  it('lists only codes that have data, with labels', () => {
    const freq = structure.dimensions.find((dimension) => dimension.id === 'FREQ');
    expect(freq?.codes.map((code) => code.id).sort()).toEqual(['M', 'Q']);
    expect(freq?.codes.find((code) => code.id === 'M')?.name).toBe('Monthly');
  });

  it('reads coverage, defaults and attributes', () => {
    expect(structure.timeRange).toEqual({ start: '1947-01-01', end: '2026-11-30' });
    expect(structure.observationCount).toBe(240988);
    expect(structure.lastUpdated).toMatch(/^2026-/);
    expect(structure.defaults).toMatchObject({ MEASURE: 'LI', ADJUSTMENT: 'AA', FREQ: 'M' });
    expect(structure.defaults).not.toHaveProperty('LASTNPERIODS');
    expect(structure.attributes.map((attribute) => attribute.id)).toContain('OBS_STATUS');
    expect(structure.version).toBe('4.1');
  });

  it('throws when the message has no structure', () => {
    expect(() => parseStructure({ data: {} }, fallback)).toThrow(/no data structure/);
  });
});

describe('buildKeyFromFilters', () => {
  it('places values at the right positions', () => {
    const built = buildKeyFromFilters(structure, { REF_AREA: ['USA', 'DEU'], MEASURE: 'LI', freq: 'm' });
    expect(built.key).toBe('USA+DEU.M.LI......');
  });

  it('accepts exact names and reports the translation', () => {
    const built = buildKeyFromFilters(structure, { REF_AREA: 'Germany' });
    expect(built.key).toBe('DEU........');
    expect(built.notes[0]).toContain('DEU');
  });

  it('accepts "+" and "," separated strings and wildcards', () => {
    expect(buildKeyFromFilters(structure, { REF_AREA: 'USA+DEU', FREQ: '*' }).key).toBe('USA+DEU........');
    expect(buildKeyFromFilters(structure, {}).key).toBe('all');
  });

  it('rejects unknown dimensions and points time filters to the period parameters', () => {
    expect(() => buildKeyFromFilters(structure, { COUNTRY: 'USA' })).toThrow(/not a dimension/);
    try {
      buildKeyFromFilters(structure, { TIME_PERIOD: '2020' });
      expect.unreachable();
    } catch (error: any) {
      expect(error.hints[0]).toContain('start_period');
    }
  });

  it('rejects unavailable values with suggestions', () => {
    try {
      buildKeyFromFilters(structure, { ADJUSTMENT: 'seasonal' });
      expect.unreachable();
    } catch (error: any) {
      expect(error.message).toContain('not an available value of dimension ADJUSTMENT');
      expect(error.hints.join(' ')).toContain('get_dimension_values');
    }
  });
});

describe('normalizeKey', () => {
  it('pads short keys and normalises case', () => {
    const built = normalizeKey(structure, 'usa.m.li');
    expect(built.key).toBe('USA.M.LI......');
    expect(built.notes[0]).toContain('3 of 9');
  });

  it('treats empty, "all" and "*" as everything', () => {
    for (const key of ['', 'all', '*', '........']) expect(normalizeKey(structure, key).key).toBe('all');
  });

  it('rejects keys with too many positions or illegal characters', () => {
    expect(() => normalizeKey(structure, 'A.B.C.D.E.F.G.H.I.J')).toThrow(/10 positions/);
    expect(() => normalizeKey(structure, 'USA/../etc')).toThrow(/Invalid filter/);
    expect(() => normalizeKey(structure, 'USA?x=1')).toThrow(/Invalid filter/);
  });
});
