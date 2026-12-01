/**
 * The OECD service used by the MCP tools: catalogue, structures and data.
 */

import { TtlCache } from "./cache.js";
import { Catalog, type Dataflow } from "./catalog.js";
import { loadConfig, type Config } from "./config.js";
import { parseCsv } from "./csv.js";
import {
  ACCEPT_ANY,
  ACCEPT_STRUCTURE_JSON,
  OecdError,
  OecdHttpClient,
} from "./http-client.js";
import {
  buildKeyFromFilters,
  normalizeKey,
  parseStructure,
  type DataStructure,
  type Filters,
} from "./structure.js";
import { cleanText } from "./text.js";

export interface DataQuery {
  dataflow: string;
  /** Positional SDMX key, e.g. "SWE+NOR.Q..". */
  filter?: string;
  /** Named filters, e.g. { REF_AREA: ["SWE", "NOR"] }. Takes precedence over `filter`. */
  filters?: Filters;
  startPeriod?: string;
  endPeriod?: string;
  /** Most recent N observations per time series. */
  lastNObservations?: number;
  /** Maximum number of rows to return. */
  limit?: number;
}

export type Cell = string | number | null;

export interface QueryResult {
  dataflow: { id: string; agency: string; version: string; name: string };
  key: string;
  start_period?: string;
  end_period?: string;
  last_n_observations?: number;
  total_observations: number;
  returned: number;
  truncated: boolean;
  /** Dimensions and attributes with the same value on every row: "CODE (Label)". */
  constants: Record<string, string>;
  columns: string[];
  rows: Cell[][];
  /** Code -> label for the coded columns in `rows`. */
  labels: Record<string, Record<string, string>>;
  notes: string[];
  explorer_url: string;
  api_url: string;
}

export const DEFAULT_ROW_LIMIT = 200;
export const MAX_ROW_LIMIT = 2000;
/** Applied per series when the caller gives neither a period nor last_n_observations. */
export const DEFAULT_LAST_N = 10;

const STRUCTURE_KEY = "structure:v1:";
const DATA_KEY = "data:v1:";
const MAX_CACHEABLE_BODY = 5 * 1024 * 1024;
const MAX_PERSISTED_BODY = 1024 * 1024;

export class OecdService {
  readonly config: Config;
  readonly http: OecdHttpClient;
  readonly cache: TtlCache;
  readonly catalog: Catalog;

  constructor(options: { config?: Config; fetchImpl?: typeof fetch } = {}) {
    this.config = options.config ?? loadConfig();
    this.http = new OecdHttpClient(this.config, options.fetchImpl);
    this.cache = new TtlCache(this.config.cacheDir);
    this.catalog = new Catalog(this.http, this.cache, this.config);
  }

  async getStructure(reference: string): Promise<DataStructure> {
    const dataflow = await this.catalog.resolve(reference);
    return this.structureOf(dataflow);
  }

  private structureOf(dataflow: Dataflow): Promise<DataStructure> {
    return this.cache.wrap(
      `${STRUCTURE_KEY}${dataflow.agency},${dataflow.id}`,
      this.config.structureTtlMs,
      async () => {
        const path = `/dataflow/${encodeURIComponent(dataflow.agency)}/${encodeURIComponent(dataflow.id)}/latest?references=all`;
        const response = await this.http.get(path, ACCEPT_STRUCTURE_JSON);
        if (response.status === 404) {
          throw new OecdError(
            `OECD has no dataflow ${dataflow.agency},${dataflow.id}.`,
            404,
            ["Use search_dataflows to find a current dataflow ID."],
          );
        }
        if (response.status !== 200) {
          throw new OecdError(
            `Could not fetch the structure of ${dataflow.id} (HTTP ${response.status}): ${cleanText(response.body, 300)}`,
            response.status,
          );
        }
        return parseStructure(JSON.parse(response.body), dataflow);
      },
    );
  }

  explorerUrl(
    structure: Pick<DataStructure, "agency" | "id" | "version">,
    options: {
      key?: string;
      startPeriod?: string;
      endPeriod?: string;
      lastNObservations?: number;
    } = {},
  ): string {
    const params = [
      `df[ds]=dsDisseminateFinalDMZ`,
      `df[id]=${encodeURIComponent(structure.id)}`,
      `df[ag]=${encodeURIComponent(structure.agency)}`,
    ];
    if (structure.version)
      params.push(`df[vs]=${encodeURIComponent(structure.version)}`);
    if (options.key && options.key !== "all")
      params.push(`dq=${encodeURIComponent(options.key)}`);
    if (options.startPeriod || options.endPeriod) {
      params.push(
        `pd=${encodeURIComponent(`${options.startPeriod ?? ""},${options.endPeriod ?? ""}`)}`,
      );
    } else if (options.lastNObservations) {
      params.push("lom=LASTNOBSERVATIONS", `lo=${options.lastNObservations}`);
    }
    params.push("to[TIME_PERIOD]=false");
    return `${this.config.explorerUrl}?${params.join("&")}`;
  }

  /** Build the key for a query without running it. */
  async buildKey(
    reference: string,
    filter?: string,
    filters?: Filters,
  ): Promise<{ structure: DataStructure; key: string; notes: string[] }> {
    const structure = await this.getStructure(reference);
    const hasNamed = filters && Object.keys(filters).length > 0;
    const built = hasNamed
      ? buildKeyFromFilters(structure, filters)
      : normalizeKey(structure, filter ?? "all");
    if (hasNamed && filter && filter.trim() !== "")
      built.notes.push(
        "Both `filters` and `filter` were given; `filters` was used.",
      );
    return { structure, ...built };
  }

  async queryData(query: DataQuery): Promise<QueryResult> {
    const { structure, key, notes } = await this.buildKey(
      query.dataflow,
      query.filter,
      query.filters,
    );
    const limit = Math.min(
      Math.max(query.limit ?? DEFAULT_ROW_LIMIT, 1),
      MAX_ROW_LIMIT,
    );

    let lastN = query.lastNObservations;
    if (!lastN && !query.startPeriod && !query.endPeriod) {
      lastN = key === "all" ? 1 : DEFAULT_LAST_N;
      notes.push(
        `No time range was given, so only the latest ${lastN} observation${lastN === 1 ? "" : "s"} per series ${lastN === 1 ? "is" : "are"} returned. ` +
          "Pass start_period/end_period or last_n_observations to change this.",
      );
    }

    const params = new URLSearchParams();
    if (query.startPeriod) params.set("startPeriod", query.startPeriod);
    if (query.endPeriod) params.set("endPeriod", query.endPeriod);
    if (lastN) params.set("lastNObservations", String(lastN));
    params.set("format", "csvfilewithlabels");
    // An empty version selects the latest version of the dataflow.
    const path = `/data/${structure.agency},${structure.id},/${key}?${params.toString()}`;

    const result: QueryResult = {
      dataflow: {
        id: structure.id,
        agency: structure.agency,
        version: structure.version,
        name: structure.name,
      },
      key,
      start_period: query.startPeriod,
      end_period: query.endPeriod,
      last_n_observations: lastN,
      total_observations: 0,
      returned: 0,
      truncated: false,
      constants: {},
      columns: [],
      rows: [],
      labels: {},
      notes,
      explorer_url: this.explorerUrl(structure, {
        key,
        startPeriod: query.startPeriod,
        endPeriod: query.endPeriod,
        lastNObservations: lastN,
      }),
      api_url: `${this.config.baseUrl}${path}`,
    };

    const csv = await this.fetchCsv(path, structure, key);
    if (csv === null) {
      notes.push(...this.emptyResultHints(structure, query));
      return result;
    }
    this.fillTable(result, csv, structure, limit);
    if (result.total_observations === 0)
      notes.push(...this.emptyResultHints(structure, query));
    return result;
  }

  /** Returns the CSV body, or null when OECD reports that the selection has no data. */
  private async fetchCsv(
    path: string,
    structure: DataStructure,
    key: string,
  ): Promise<string | null> {
    const cacheKey = `${DATA_KEY}${path}`;
    const cached = await this.cache.get<string | null>(
      cacheKey,
      this.config.dataTtlMs,
    );
    if (cached && !cached.stale) return cached.value;

    const response = await this.http.get(path, ACCEPT_ANY);
    const message = cleanText(response.body, 300);

    let body: string | null;
    if (response.status === 200) {
      body = response.body;
    } else if (
      response.status === 404 &&
      /^no\s?(records|results)\s?found/i.test(message.replace(/\s/g, ""))
    ) {
      body = null;
    } else if (response.status === 404) {
      throw new OecdError(
        `OECD could not find data for ${structure.id} with key "${key}": ${message || "not found"}`,
        404,
        [
          "Check the dataflow ID with search_dataflows and the values with get_data_structure.",
        ],
      );
    } else {
      throw new OecdError(
        `OECD rejected the query (HTTP ${response.status}): ${message || "no details given"}`,
        response.status,
        [
          `Dimension order of ${structure.id}: ${structure.dimensions.map((dimension) => dimension.id).join(".")}`,
          "Pass `filters` as an object keyed by dimension ID to let the server build the key.",
        ],
      );
    }

    const size = body?.length ?? 0;
    if (size <= MAX_CACHEABLE_BODY)
      await this.cache.set(cacheKey, body, size <= MAX_PERSISTED_BODY);
    return body;
  }

  private emptyResultHints(
    structure: DataStructure,
    query: DataQuery,
  ): string[] {
    const hints = ["No observations match this selection."];
    if (structure.timeRange && (query.startPeriod || query.endPeriod)) {
      hints.push(
        `Data in this dataflow covers ${structure.timeRange.start} to ${structure.timeRange.end}.`,
      );
    }
    hints.push(
      "Each selected value exists in the dataflow, but not necessarily in combination. Leave more dimensions open, then narrow down using the returned rows.",
    );
    return hints;
  }

  private fillTable(
    result: QueryResult,
    csv: string,
    structure: DataStructure,
    limit: number,
  ): void {
    const table = parseCsv(csv);
    const header = table[0] ?? [];
    const records = table
      .slice(1)
      .filter((record) => record.length === header.length);
    result.total_observations = records.length;
    if (records.length === 0) return;

    // Layout: STRUCTURE, STRUCTURE_ID, STRUCTURE_NAME, ACTION, then (code, label) column pairs.
    const start =
      header.indexOf("ACTION") >= 0
        ? header.indexOf("ACTION") + 1
        : Math.max(header.indexOf(structure.dimensions[0]?.id ?? ""), 0);
    interface Field {
      id: string;
      codeAt: number;
      labelAt: number;
    }
    const fields: Field[] = [];
    for (let at = start; at + 1 < header.length; at += 2)
      fields.push({ id: header[at], codeAt: at, labelAt: at + 1 });

    const timeId = structure.timeDimension;
    const timeField = fields.find((field) => field.id === timeId);
    const valueField = fields.find((field) => field.id === "OBS_VALUE");
    const dimensionIds = new Set(
      structure.dimensions.map((dimension) => dimension.id),
    );

    const varying: Field[] = [];
    for (const field of fields) {
      if (field === timeField || field === valueField) continue;
      const first = records[0][field.codeAt];
      if (records.every((record) => record[field.codeAt] === first)) {
        if (first === "") continue;
        const label = records[0][field.labelAt];
        result.constants[field.id] =
          label && label !== first ? `${first} (${label})` : first;
      } else {
        varying.push(field);
      }
    }
    const seriesFields = varying.filter((field) => dimensionIds.has(field.id));
    const attributeFields = varying.filter(
      (field) => !dimensionIds.has(field.id),
    );

    const time = (record: string[]) =>
      timeField ? record[timeField.codeAt] : "";
    let selected = records;
    if (records.length > limit) {
      // Keep the most recent observations when the result has to be cut.
      selected = [...records]
        .sort((a, b) => time(b).localeCompare(time(a)))
        .slice(0, limit);
      result.truncated = true;
      result.notes.push(
        `Showing the ${limit} most recent of ${records.length} observations. Narrow the filters or the period, or raise \`limit\` (max ${MAX_ROW_LIMIT}).`,
      );
    }
    selected = [...selected].sort((a, b) => {
      for (const field of seriesFields) {
        const order = a[field.codeAt].localeCompare(b[field.codeAt]);
        if (order !== 0) return order;
      }
      return time(a).localeCompare(time(b));
    });

    const ordered = [
      ...seriesFields,
      ...(timeField ? [timeField] : []),
      ...(valueField ? [valueField] : []),
      ...attributeFields,
    ];
    result.columns = ordered.map((field) => field.id);
    result.rows = selected.map((record) =>
      ordered.map((field) => {
        const raw = record[field.codeAt];
        if (field !== valueField) return raw;
        if (raw === "") return null;
        const number = Number(raw);
        return Number.isNaN(number) ? raw : number;
      }),
    );
    result.returned = result.rows.length;

    for (const field of varying) {
      const labels: Record<string, string> = {};
      for (const record of selected) {
        const code = record[field.codeAt];
        const label = record[field.labelAt];
        if (code !== "" && label && label !== code) labels[code] = label;
      }
      if (Object.keys(labels).length > 0) result.labels[field.id] = labels;
    }
  }
}
