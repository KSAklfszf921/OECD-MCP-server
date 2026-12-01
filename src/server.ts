/**
 * The MCP server: tools, resources and prompts. Shared by the stdio and
 * HTTP transports.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { POPULAR_DATASETS } from "./aliases.js";
import { topicNames, type Dataflow, type Topic } from "./catalog.js";
import { SERVER_NAME, SERVER_VERSION } from "./config.js";
import {
  COUNTRIES,
  FILTER_GUIDE,
  GLOSSARY,
  SERVER_INSTRUCTIONS,
} from "./guides.js";
import { OecdError } from "./http-client.js";
import { log } from "./logger.js";
import {
  DEFAULT_LAST_N,
  DEFAULT_ROW_LIMIT,
  MAX_ROW_LIMIT,
  OecdService,
} from "./oecd.js";
import { registerPrompts } from "./prompts.js";
import { keyTemplate } from "./structure.js";
import { cleanText } from "./text.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;
const LOCAL_ONLY = { ...READ_ONLY, openWorldHint: false } as const;

const PERIOD = /^\d{4}(-(Q[1-4]|S[12]|W\d{2}|\d{2}(-\d{2})?))?$/;

const dataflowId = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe(
    'Dataflow ID from search_dataflows (e.g. "DSD_NAMAIN1@DF_QNA") or an alias such as "QNA", "CLI", "CPI"',
  );
const period = (what: string) =>
  z
    .string()
    .trim()
    .regex(PERIOD, "Use YYYY, YYYY-Qn or YYYY-MM")
    .optional()
    .describe(`${what}: "2020", "2020-Q1" or "2020-01"`);
const filters = z
  .record(z.string(), z.union([z.string(), z.array(z.string())]))
  .optional()
  .describe(
    'Recommended. Values per dimension ID, e.g. {"REF_AREA": ["SWE", "NOR"], "FREQ": "Q"}. Dimensions left out stay open.',
  );
const filter = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .describe(
    'Alternative to `filters`: positional SDMX key in dimension order, e.g. "SWE+NOR.Q..". Empty positions select all values.',
  );
const category = z
  .string()
  .trim()
  .max(40)
  .optional()
  .describe('Category ID from get_categories, e.g. "ECO", "HEA", "EDU"');

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function ok(payload: unknown): ToolResult {
  return {
    content: [
      {
        type: "text",
        text: typeof payload === "string" ? payload : JSON.stringify(payload),
      },
    ],
  };
}

/** Run a tool handler and turn failures into actionable error results. */
async function run(
  tool: string,
  handler: () => Promise<unknown>,
): Promise<ToolResult> {
  try {
    return ok(await handler());
  } catch (error) {
    if (error instanceof OecdError) {
      const hints = error.hints.map((hint) => `\n- ${hint}`).join("");
      return {
        content: [{ type: "text", text: `${error.message}${hints}` }],
        isError: true,
      };
    }
    log("error", `Unexpected error in ${tool}`, error);
    return {
      content: [
        {
          type: "text",
          text: `Unexpected error in ${tool}: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
}

function summarize(dataflow: Dataflow, topics: Topic[]) {
  return {
    id: dataflow.id,
    ...(dataflow.alias ? { alias: dataflow.alias } : {}),
    name: dataflow.name,
    ...(dataflow.topics.length
      ? { categories: topicNames(dataflow, topics) }
      : {}),
    ...(dataflow.description
      ? { description: cleanText(dataflow.description, 220) }
      : {}),
  };
}

export function createServer(
  service: OecdService = new OecdService(),
): McpServer {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      title: "OECD Data",
      version: SERVER_VERSION,
      websiteUrl: "https://github.com/isakskogstad/OECD-MCP",
    },
    { instructions: SERVER_INSTRUCTIONS },
  );
  const { catalog } = service;

  const fallbackNote = async () =>
    (await catalog.load()).source === "fallback"
      ? {
          warning:
            "The OECD catalogue could not be reached; only a built-in list of popular dataflows is available right now.",
        }
      : {};

  // ---------- Discovery ----------

  server.registerTool(
    "search_dataflows",
    {
      title: "Search OECD datasets",
      description:
        'Search all OECD datasets (dataflows) by keyword, ranked by relevance. Matches titles, IDs, categories and descriptions. Use short topical keywords ("unemployment rate", "health expenditure", "house prices"), not full questions. Returns dataflow IDs to use with the other tools.',
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe('Keywords, e.g. "GDP per capita" or "life expectancy"'),
        category,
        limit: z.coerce
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Maximum number of results (default 10)"),
      },
      annotations: READ_ONLY,
    },
    ({ query, category, limit }) =>
      run("search_dataflows", async () => {
        const { topics } = await catalog.load();
        const found = await catalog.search(query, { category, limit });
        return {
          query,
          total_matches: found.total,
          ...(found.partial
            ? {
                note: "No dataflow matches all keywords; showing the best partial matches. Try fewer or different keywords.",
              }
            : {}),
          ...(found.total === 0
            ? {
                note: "No matches. Try broader keywords or browse with get_categories and list_dataflows.",
              }
            : {}),
          ...(await fallbackNote()),
          results: found.results.map(({ dataflow }) =>
            summarize(dataflow, topics),
          ),
        };
      }),
  );

  server.registerTool(
    "list_dataflows",
    {
      title: "List OECD datasets",
      description:
        "Browse OECD datasets alphabetically, optionally within one category or subcategory. Use `offset` to page. For a specific topic search_dataflows is usually faster.",
      inputSchema: {
        category,
        limit: z.coerce
          .number()
          .int()
          .min(1)
          .max(200)
          .default(50)
          .describe("Page size (default 50)"),
        offset: z.coerce
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Number of dataflows to skip (default 0)"),
      },
      annotations: READ_ONLY,
    },
    ({ category, limit, offset }) =>
      run("list_dataflows", async () => {
        const page = await catalog.list({ category, limit, offset });
        const next = offset + page.dataflows.length;
        return {
          total: page.total,
          offset,
          returned: page.dataflows.length,
          ...(next < page.total ? { next_offset: next } : {}),
          ...(await fallbackNote()),
          dataflows: page.dataflows.map((dataflow) => ({
            id: dataflow.id,
            ...(dataflow.alias ? { alias: dataflow.alias } : {}),
            name: dataflow.name,
          })),
        };
      }),
  );

  server.registerTool(
    "get_categories",
    {
      title: "List OECD data categories",
      description:
        "List the OECD topic categories and their subcategories with the number of datasets in each. Use the IDs as `category` in search_dataflows and list_dataflows.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () =>
      run("get_categories", async () => {
        const topics = await catalog.topics();
        return {
          ...(await fallbackNote()),
          categories: topics.map((topic) => ({
            id: topic.id,
            name: topic.name,
            dataflows: topic.dataflowCount,
            subcategories: topic.subtopics,
          })),
        };
      }),
  );

  server.registerTool(
    "get_popular_datasets",
    {
      title: "Popular OECD datasets",
      description:
        "A short curated list of frequently used OECD datasets with easy aliases (QNA, CLI, CPI, EO, …). A good starting point for common economic and social indicators.",
      inputSchema: {},
      annotations: LOCAL_ONLY,
    },
    () =>
      run("get_popular_datasets", async () => ({
        datasets: POPULAR_DATASETS.map((entry) => ({
          alias: entry.alias,
          id: entry.id,
          name: entry.name,
          description: entry.summary,
        })),
      })),
  );

  // ---------- Structure ----------

  server.registerTool(
    "get_data_structure",
    {
      title: "Describe an OECD dataset",
      description:
        "Describe a dataset before querying it: its dimensions in key order, the values that actually have data, time coverage, number of observations, last update and OECD's default selection. Long value lists are shortened; use get_dimension_values to search them.",
      inputSchema: {
        dataflow_id: dataflowId,
        max_values: z.coerce
          .number()
          .int()
          .min(0)
          .max(500)
          .default(30)
          .describe("Maximum values listed per dimension (default 30)"),
      },
      annotations: READ_ONLY,
    },
    ({ dataflow_id, max_values }) =>
      run("get_data_structure", async () => {
        const structure = await service.getStructure(dataflow_id);
        return {
          id: structure.id,
          agency: structure.agency,
          version: structure.version,
          name: structure.name,
          description: cleanText(structure.description, 600) || undefined,
          observations: structure.observationCount,
          time_coverage: structure.timeRange,
          last_updated: structure.lastUpdated,
          key_template: keyTemplate(structure),
          defaults:
            Object.keys(structure.defaults).length > 0
              ? structure.defaults
              : undefined,
          dimensions: structure.dimensions.map((dimension) => ({
            id: dimension.id,
            name: dimension.name,
            position: dimension.position,
            value_count: dimension.codes.length,
            ...(dimension.codes.length > max_values
              ? { values_truncated: true }
              : {}),
            values: Object.fromEntries(
              dimension.codes
                .slice(0, max_values)
                .map((code) => [code.id, code.name]),
            ),
          })),
          time_dimension: structure.timeDimension,
          attributes: Object.fromEntries(
            structure.attributes.map((attribute) => [
              attribute.id,
              attribute.name,
            ]),
          ),
          explorer_url: service.explorerUrl(structure),
        };
      }),
  );

  server.registerTool(
    "get_dimension_values",
    {
      title: "List values of a dimension",
      description:
        "List or search the values (codes and names) of one dimension of a dataset, limited to values that have data. Use it to find the code for a country, measure, industry and so on.",
      inputSchema: {
        dataflow_id: dataflowId,
        dimension: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe(
            'Dimension ID from get_data_structure, e.g. "REF_AREA" or "MEASURE"',
          ),
        search: z
          .string()
          .trim()
          .max(100)
          .optional()
          .describe("Only values whose code or name contains this text"),
        limit: z.coerce
          .number()
          .int()
          .min(1)
          .max(1000)
          .default(200)
          .describe("Maximum number of values (default 200)"),
        offset: z.coerce
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Number of values to skip (default 0)"),
      },
      annotations: READ_ONLY,
    },
    ({ dataflow_id, dimension, search, limit, offset }) =>
      run("get_dimension_values", async () => {
        const structure = await service.getStructure(dataflow_id);
        const found = structure.dimensions.find(
          (item) => item.id.toUpperCase() === dimension.toUpperCase(),
        );
        if (!found) {
          throw new OecdError(
            `"${dimension}" is not a dimension of ${structure.id}.`,
            undefined,
            [
              `Dimensions: ${structure.dimensions.map((item) => `${item.id} (${item.name})`).join(", ")}.`,
            ],
          );
        }
        const needle = search?.toLowerCase();
        const matches = needle
          ? found.codes.filter(
              (code) =>
                code.id.toLowerCase().includes(needle) ||
                code.name.toLowerCase().includes(needle),
            )
          : found.codes;
        const page = matches.slice(offset, offset + limit);
        return {
          dataflow: structure.id,
          dimension: found.id,
          name: found.name,
          position: found.position,
          total: matches.length,
          returned: page.length,
          ...(offset + page.length < matches.length
            ? { next_offset: offset + page.length }
            : {}),
          values: Object.fromEntries(page.map((code) => [code.id, code.name])),
        };
      }),
  );

  // ---------- Data ----------

  server.registerTool(
    "query_data",
    {
      title: "Query OECD data",
      description:
        `Fetch observations from a dataset. Select series with \`filters\` (object keyed by dimension ID; recommended) or \`filter\` (positional SDMX key), and time with start_period/end_period. ` +
        `Returns a compact table: \`columns\` + \`rows\`, \`constants\` (values shared by all rows, e.g. unit), \`labels\` (code names) and \`notes\`. ` +
        `Without a time range the latest ${DEFAULT_LAST_N} observations per series are returned. At most \`limit\` rows are returned (default ${DEFAULT_ROW_LIMIT}), most recent first when cut. ` +
        `Call get_data_structure first to learn the dimension IDs and codes.`,
      inputSchema: {
        dataflow_id: dataflowId,
        filters,
        filter,
        start_period: period("First period to include"),
        end_period: period("Last period to include"),
        last_n_observations: z.coerce
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe(
            "Most recent N observations of each series (not N rows in total)",
          ),
        limit: z.coerce
          .number()
          .int()
          .min(1)
          .max(MAX_ROW_LIMIT)
          .default(DEFAULT_ROW_LIMIT)
          .describe(
            `Maximum rows returned (default ${DEFAULT_ROW_LIMIT}, max ${MAX_ROW_LIMIT})`,
          ),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run("query_data", () =>
        service.queryData({
          dataflow: args.dataflow_id,
          filters: args.filters,
          filter: args.filter,
          startPeriod: args.start_period,
          endPeriod: args.end_period,
          lastNObservations: args.last_n_observations,
          limit: args.limit,
        }),
      ),
  );

  server.registerTool(
    "get_dataflow_url",
    {
      title: "Link to OECD Data Explorer",
      description:
        "Build a link to OECD Data Explorer for a dataset, optionally with the same filters and period as a query, so the user can view, chart and download the data in the browser. (query_data already includes this link.)",
      inputSchema: {
        dataflow_id: dataflowId,
        filters,
        filter,
        start_period: period("First period to show"),
        end_period: period("Last period to show"),
      },
      annotations: READ_ONLY,
    },
    (args) =>
      run("get_dataflow_url", async () => {
        const { structure, key } = await service.buildKey(
          args.dataflow_id,
          args.filter,
          args.filters,
        );
        return {
          dataflow: structure.id,
          name: structure.name,
          url: service.explorerUrl(structure, {
            key,
            startPeriod: args.start_period,
            endPeriod: args.end_period,
          }),
        };
      }),
  );

  // ---------- Resources ----------

  const json = (uri: URL, payload: unknown) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  });
  const markdown = (uri: URL, text: string) => ({
    contents: [{ uri: uri.href, mimeType: "text/markdown", text }],
  });

  server.registerResource(
    "categories",
    "oecd://categories",
    {
      title: "OECD data categories",
      description:
        "OECD topic categories and subcategories with dataset counts",
      mimeType: "application/json",
    },
    async (uri) => json(uri, await catalog.topics()),
  );
  server.registerResource(
    "popular-dataflows",
    "oecd://dataflows/popular",
    {
      title: "Popular OECD datasets",
      description: "Curated list of frequently used datasets and their aliases",
      mimeType: "application/json",
    },
    async (uri) => json(uri, POPULAR_DATASETS),
  );
  server.registerResource(
    "countries",
    "oecd://countries",
    {
      title: "Country codes",
      description:
        "ISO 3166-1 alpha-3 codes for OECD members, key partners, aggregates and country groups",
      mimeType: "application/json",
    },
    async (uri) => json(uri, COUNTRIES),
  );
  server.registerResource(
    "filter-guide",
    "oecd://filter-guide",
    {
      title: "Filter guide",
      description: "How to select series and time periods in query_data",
      mimeType: "text/markdown",
    },
    async (uri) => markdown(uri, FILTER_GUIDE),
  );
  server.registerResource(
    "glossary",
    "oecd://glossary",
    {
      title: "Glossary",
      description: "Common OECD/SDMX dimensions, attributes, codes and terms",
      mimeType: "application/json",
    },
    async (uri) => json(uri, GLOSSARY),
  );
  server.registerResource(
    "llm-instructions",
    "oecd://llm-instructions",
    {
      title: "Usage instructions",
      description: "How an AI assistant should use this server",
      mimeType: "text/markdown",
    },
    async (uri) => markdown(uri, SERVER_INSTRUCTIONS),
  );
  server.registerResource(
    "api-info",
    "oecd://api/info",
    {
      title: "API information",
      description:
        "The OECD SDMX API behind this server, its rate limit and this server's current usage",
      mimeType: "application/json",
    },
    async (uri) =>
      json(uri, {
        server: { name: SERVER_NAME, version: SERVER_VERSION },
        api: {
          base_url: service.config.baseUrl,
          standard: "SDMX REST 2.1",
          authentication: "None (public API)",
          rate_limit:
            "OECD allows 60 data downloads per hour per IP address and blocks VPNs and anonymised networks.",
          documentation:
            "https://www.oecd.org/en/data/insights/data-explainers/2024/09/api.html",
          terms: "https://www.oecd.org/en/about/terms-conditions.html",
          data_explorer: "https://data-explorer.oecd.org/",
        },
        usage: {
          requests_last_hour: service.http.usage().lastHour,
          hourly_budget: service.http.usage().budget,
        },
        cache: { directory: service.config.cacheDir ?? "memory only" },
      }),
  );

  registerPrompts(server);
  return server;
}
