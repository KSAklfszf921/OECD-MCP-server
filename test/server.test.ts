import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseCountries } from '../src/prompts.js';
import { createServer } from '../src/server.js';
import { testService, type Route } from './helpers.js';

let client: Client;

async function connect(overrides: Record<string, Route> = {}) {
  const { service, calls } = testService(overrides);
  const server = createServer(service);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { calls };
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
  const text = result.content[0].text;
  return { isError: result.isError === true, text, json: () => JSON.parse(text) };
}

beforeEach(async () => {
  await connect();
});
afterEach(async () => {
  await client.close();
});

describe('MCP server', () => {
  it('announces itself with instructions', () => {
    expect(client.getServerVersion()).toMatchObject({ name: 'oecd-mcp', title: 'OECD Data' });
    const instructions = client.getInstructions() ?? '';
    expect(instructions.slice(0, 512)).toContain('query_data');
    expect(instructions.slice(0, 512)).toContain('60 downloads per hour');
  });

  it('lists read-only tools with titles and schemas', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      'search_dataflows', 'list_dataflows', 'get_categories', 'get_popular_datasets',
      'get_data_structure', 'get_dimension_values', 'query_data', 'get_dataflow_url',
    ]);
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.inputSchema.type).toBe('object');
    }
    expect(tools.find((tool) => tool.name === 'query_data')?.inputSchema.required).toEqual(['dataflow_id']);
  });

  it('searches dataflows', async () => {
    const result = (await call('search_dataflows', { query: 'life expectancy' })).json();
    expect(result.total_matches).toBe(2);
    expect(result.results[0]).toMatchObject({ id: 'DSD_HEALTH_STAT@DF_LE', alias: 'LE', categories: ['Health'] });
  });

  it('lists dataflows and categories', async () => {
    const list = (await call('list_dataflows', { limit: 3 })).json();
    expect(list).toMatchObject({ total: 10, returned: 3, next_offset: 3 });
    const categories = (await call('get_categories')).json().categories;
    expect(categories).toHaveLength(16);
    expect(categories[0]).toHaveProperty('subcategories');
  });

  it('lists popular datasets without calling OECD', async () => {
    await client.close();
    const { calls } = await connect();
    const popular = (await call('get_popular_datasets')).json().datasets;
    expect(popular.some((dataset: { alias: string }) => dataset.alias === 'QNA')).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('describes a data structure and truncates long value lists', async () => {
    const structure = (await call('get_data_structure', { dataflow_id: 'CLI', max_values: 3 })).json();
    expect(structure).toMatchObject({ id: 'DSD_STES@DF_CLI', observations: 240988, defaults: { MEASURE: 'LI' } });
    const measure = structure.dimensions.find((dimension: { id: string }) => dimension.id === 'MEASURE');
    expect(measure.value_count).toBe(41);
    expect(measure.values_truncated).toBe(true);
    expect(Object.keys(measure.values)).toHaveLength(3);
    expect(structure.explorer_url).toContain('data-explorer.oecd.org');
  });

  it('searches dimension values', async () => {
    const values = (await call('get_dimension_values', { dataflow_id: 'CLI', dimension: 'ref_area', search: 'united' })).json();
    expect(values.values).toEqual({ GBR: 'United Kingdom', USA: 'United States' });
    const missing = await call('get_dimension_values', { dataflow_id: 'CLI', dimension: 'NOPE' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('REF_AREA');
  });

  it('queries data and coerces numeric strings', async () => {
    const result = (await call('query_data', { dataflow_id: 'CLI', filters: { REF_AREA: ['USA', 'DEU'] }, last_n_observations: '2' })).json();
    expect(result.total_observations).toBe(16);
    expect(result.explorer_url).toContain('dq=USA%2BDEU');
  });

  it('returns actionable errors instead of throwing', async () => {
    const unknown = await call('query_data', { dataflow_id: 'CLI', filters: { REF_AREA: 'Atlantis' } });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain('not an available value of dimension REF_AREA');
    const noFlow = await call('get_data_structure', { dataflow_id: 'does_not_exist' });
    expect(noFlow.isError).toBe(true);
    expect(noFlow.text).toContain('Unknown dataflow');
  });

  it('rejects malformed periods', async () => {
    const result = await client.callTool({ name: 'query_data', arguments: { dataflow_id: 'CLI', start_period: 'last year' } }).catch((error) => ({ isError: true, content: [{ text: String(error) }] }));
    expect((result as { isError?: boolean }).isError).toBe(true);
  });

  it('builds Data Explorer links', async () => {
    const link = (await call('get_dataflow_url', { dataflow_id: 'CLI', filters: { REF_AREA: 'USA' }, start_period: '2020-01' })).json();
    expect(link.url).toContain('dq=USA........');
    expect(link.url).toContain('pd=2020-01%2C');
  });

  it('warns when only the fallback catalogue is available', async () => {
    await client.close();
    await connect({ '/dataflow/all': { status: 503, body: '' } });
    const result = (await call('search_dataflows', { query: 'national accounts' })).json();
    expect(result.warning).toContain('could not be reached');
    expect(result.results[0].alias).toBe('QNA');
  });

  it('serves resources', async () => {
    const { resources } = await client.listResources();
    expect(resources.map((resource) => resource.uri).sort()).toEqual([
      'oecd://api/info', 'oecd://categories', 'oecd://countries', 'oecd://dataflows/popular',
      'oecd://filter-guide', 'oecd://glossary', 'oecd://llm-instructions',
    ]);
    for (const resource of resources) {
      const { contents } = await client.readResource({ uri: resource.uri });
      expect((contents[0] as { text: string }).text.length, resource.uri).toBeGreaterThan(50);
    }
  });

  it('serves prompts', async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts).toHaveLength(7);
    const prompt = await client.getPrompt({ name: 'compare_countries', arguments: { indicator: 'GDP per capita', countries: 'nordic', year: '2023' } });
    const text = (prompt.messages[0].content as { text: string }).text;
    expect(text).toContain('["DNK","FIN","ISL","NOR","SWE"]');
    expect(text).toContain('"2023"');
  });
});

describe('parseCountries', () => {
  it('expands groups and normalises lists', () => {
    expect(parseCountries('G7')).toHaveLength(7);
    expect(parseCountries('swe, nor;dnk')).toEqual(['SWE', 'NOR', 'DNK']);
  });
});
