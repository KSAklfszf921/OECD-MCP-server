/**
 * The OECD dataflow catalogue: every dataset published on sdmx.oecd.org,
 * with its topics, fetched live and cached. Provides search, browsing and
 * resolution of the identifiers users and models tend to type.
 */

import { ALIASES, aliasFor, findAlias } from "./aliases.js";
import type { TtlCache } from "./cache.js";
import type { Config } from "./config.js";
import {
  ACCEPT_STRUCTURE_JSON,
  OecdError,
  type OecdHttpClient,
} from "./http-client.js";
import { log } from "./logger.js";
import { cleanText } from "./text.js";

export interface Dataflow {
  agency: string;
  /** Unique dataflow ID, e.g. "DSD_NAMAIN1@DF_QNA". */
  id: string;
  version: string;
  name: string;
  description: string;
  /** Top-level OECD topic IDs, e.g. ["ECO"]. */
  topics: string[];
  /** Second-level topic IDs, e.g. ["ECO_LEA"]. */
  subtopics: string[];
  alias?: string;
}

export interface Topic {
  id: string;
  name: string;
  subtopics: Array<{ id: string; name: string }>;
}

export interface CatalogData {
  source: "oecd" | "fallback";
  fetchedAt: string;
  dataflows: Dataflow[];
  topics: Topic[];
}

export interface SearchResult {
  dataflow: Dataflow;
  score: number;
}

const CATALOG_KEY = "catalog:v1";
const DESCRIPTION_LIMIT = 700;

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "per",
  "the",
  "to",
  "with",
  "data",
  "dataset",
  "datasets",
  "oecd",
  "statistics",
]);

/** Query term -> phrases OECD uses in dataset titles for the same concept. */
const SYNONYMS: Record<string, string[]> = {
  gdp: ['gross domestic product', 'national accounts'],
  cpi: ['consumer price'],
  inflation: ['consumer price'],
  lei: ['leading indicator'],
  cli: ['leading indicator'],
  job: ['employment'],
  jobless: ['unemployment'],
  wage: ['earnings'],
  salary: ['earnings', 'wage'],
  salarie: ['earnings', 'wage'],
  spending: ['expenditure'],
  cost: ['expenditure'],
  tax: ['revenue statistics', 'taxation'],
  gini: ['income distribution'],
  inequality: ['income distribution'],
  poverty: ['income distribution'],
  housing: ['house price'],
  home: ['house'],
  oda: ['official development assistance', 'dac1'],
  aid: ['official development assistance', 'dac1'],
  fdi: ['foreign direct investment'],
  ppp: ['purchasing power'],
  rd: ['research and development', 'r&d'],
  'r&d': ['research and development', 'science and technology'],
  research: ['r&d'],
  co2: ['greenhouse gas', 'emission'],
  carbon: ['greenhouse gas', 'co2'],
  ghg: ['greenhouse gas'],
  healthcare: ['health'],
  school: ['education'],
  forecast: ['economic outlook', 'projection'],
  debt: ['liabilities'],
  pension: ['pension'],
  trade: ['trade'],
  export: ['trade'],
  import: ['trade'],
};

interface IndexEntry {
  dataflow: Dataflow;
  name: string;
  id: string;
  description: string;
  topics: string;
}

export class Catalog {
  private index: { data: CatalogData; entries: IndexEntry[] } | null = null;

  constructor(
    private readonly http: OecdHttpClient,
    private readonly cache: TtlCache,
    private readonly config: Config,
  ) {}

  /** Load the catalogue from cache or OECD; never rejects (falls back to the alias list). */
  async load(): Promise<CatalogData> {
    let data: CatalogData;
    try {
      data = await this.cache.wrap(CATALOG_KEY, this.config.catalogTtlMs, () =>
        this.fetchCatalog(),
      );
    } catch (error) {
      log(
        "warn",
        "Could not load the OECD catalogue, using the built-in dataset list",
        error,
      );
      data = fallbackCatalog();
    }
    if (this.index?.data !== data) {
      this.index = {
        data,
        entries: data.dataflows.map((dataflow) => ({
          dataflow,
          name: dataflow.name.toLowerCase(),
          id: dataflow.id.toLowerCase(),
          description: dataflow.description.toLowerCase(),
          topics: topicNames(dataflow, data.topics).join(" ").toLowerCase(),
        })),
      };
    }
    return data;
  }

  private async fetchCatalog(): Promise<CatalogData> {
    const flows = await this.http.get("/dataflow/all", ACCEPT_STRUCTURE_JSON);
    if (flows.status !== 200) {
      throw new OecdError(
        `Could not list OECD dataflows (HTTP ${flows.status}).`,
        flows.status,
      );
    }
    const rawFlows: any[] = JSON.parse(flows.body)?.data?.dataflows ?? [];
    if (rawFlows.length === 0)
      throw new OecdError("OECD returned an empty dataflow list.");

    // Topics are a nice-to-have: the catalogue still works without them.
    let topics: Topic[] = [];
    const topicsByFlow = new Map<
      string,
      { topics: Set<string>; subtopics: Set<string> }
    >();
    try {
      const scheme = await this.http.get(
        "/categoryscheme/OECD/OECDCS1/latest",
        ACCEPT_STRUCTURE_JSON,
      );
      const links = await this.http.get(
        "/categorisation/all",
        ACCEPT_STRUCTURE_JSON,
      );
      if (scheme.status === 200 && links.status === 200) {
        topics = parseTopics(JSON.parse(scheme.body));
        for (const item of JSON.parse(links.body)?.data?.categorisations ??
          []) {
          const source = /Dataflow=([^:]+):([^(]+)\(/.exec(item.source ?? "");
          const target = /Category=OECD:OECDCS1\([^)]*\)\.(.+)$/.exec(
            item.target ?? "",
          );
          if (!source || !target) continue;
          const key = `${source[1]},${source[2]}`;
          const entry = topicsByFlow.get(key) ?? {
            topics: new Set(),
            subtopics: new Set(),
          };
          const [topic, subtopic] = target[1].split(".");
          entry.topics.add(topic);
          if (subtopic) entry.subtopics.add(subtopic);
          topicsByFlow.set(key, entry);
        }
      }
    } catch (error) {
      log("warn", "Could not load OECD topics; continuing without them", error);
    }

    const dataflows: Dataflow[] = rawFlows
      .filter((flow) => flow?.id && flow?.agencyID)
      .map((flow) => {
        const assigned = topicsByFlow.get(`${flow.agencyID},${flow.id}`);
        const name = cleanText(flow.name ?? flow.names?.en ?? flow.id);
        const description = cleanText(
          flow.description ?? flow.descriptions?.en ?? "",
          DESCRIPTION_LIMIT,
        );
        const dataflow: Dataflow = {
          agency: flow.agencyID,
          id: flow.id,
          version: flow.version ?? "",
          name,
          description: description === name ? "" : description,
          topics: [...(assigned?.topics ?? [])].sort(),
          subtopics: [...(assigned?.subtopics ?? [])].sort(),
        };
        const alias = aliasFor(dataflow.agency, dataflow.id);
        if (alias) dataflow.alias = alias;
        return dataflow;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      source: "oecd",
      fetchedAt: new Date().toISOString(),
      dataflows,
      topics,
    };
  }

  async topics(): Promise<Array<Topic & { dataflowCount: number }>> {
    const data = await this.load();
    return data.topics.map((topic) => ({
      ...topic,
      dataflowCount: data.dataflows.filter((flow) =>
        flow.topics.includes(topic.id),
      ).length,
    }));
  }

  private async entries(category?: string): Promise<IndexEntry[]> {
    const data = await this.load();
    const entries = this.index!.entries;
    if (!category) return entries;

    const wanted = category.trim().toUpperCase();
    const known = data.topics.some(
      (topic) =>
        topic.id === wanted || topic.subtopics.some((sub) => sub.id === wanted),
    );
    if (!known && data.topics.length > 0) {
      throw new OecdError(`Unknown category "${category}".`, undefined, [
        `Valid categories: ${data.topics.map((topic) => `${topic.id} (${topic.name})`).join(", ")}.`,
        "Subcategory IDs from get_categories are accepted too.",
      ]);
    }
    return entries.filter(
      ({ dataflow }) =>
        dataflow.topics.includes(wanted) || dataflow.subtopics.includes(wanted),
    );
  }

  async list(options: {
    category?: string;
    limit: number;
    offset: number;
  }): Promise<{ total: number; dataflows: Dataflow[] }> {
    const entries = await this.entries(options.category);
    return {
      total: entries.length,
      dataflows: entries
        .slice(options.offset, options.offset + options.limit)
        .map((entry) => entry.dataflow),
    };
  }

  /**
   * Ranked keyword search. All query terms must match (in the title, ID,
   * topic or description); if nothing matches every term, the best partial
   * matches are returned instead.
   */
  async search(
    query: string,
    options: { category?: string; limit: number },
  ): Promise<{ total: number; partial: boolean; results: SearchResult[] }> {
    const entries = await this.entries(options.category);
    const phrase = query.trim().toLowerCase();
    const tokens = tokenize(phrase);
    if (tokens.length === 0) return { total: 0, partial: false, results: [] };

    const full: SearchResult[] = [];
    const partial: Array<SearchResult & { matched: number }> = [];
    for (const entry of entries) {
      let score = 0;
      let matched = 0;
      for (const token of tokens) {
        const tokenScore = scoreToken(entry, token);
        if (tokenScore > 0) matched++;
        score += tokenScore;
      }
      if (matched === 0) continue;
      if (tokens.length > 1 && entry.name.includes(phrase)) score += 15;
      if (entry.dataflow.alias) score += 3;
      if (matched === tokens.length)
        full.push({ dataflow: entry.dataflow, score });
      else partial.push({ dataflow: entry.dataflow, score, matched });
    }

    const byScore = (a: SearchResult, b: SearchResult) =>
      b.score - a.score ||
      a.dataflow.name.length - b.dataflow.name.length ||
      a.dataflow.name.localeCompare(b.dataflow.name);

    if (full.length > 0) {
      full.sort(byScore);
      return {
        total: full.length,
        partial: false,
        results: full.slice(0, options.limit),
      };
    }
    partial.sort((a, b) => b.matched - a.matched || byScore(a, b));
    return {
      total: partial.length,
      partial: true,
      results: partial
        .slice(0, options.limit)
        .map(({ dataflow, score }) => ({ dataflow, score })),
    };
  }

  /**
   * Resolve whatever identifies a dataflow: an alias ("QNA"), a dataflow ID
   * ("DSD_NAMAIN1@DF_QNA"), its short form ("DF_QNA"), or a full reference
   * ("OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA,1.1" / "OECD.SDD.NAD:DSD_NAMAIN1@DF_QNA(1.1)").
   */
  async resolve(reference: string): Promise<Dataflow> {
    const ref = reference.trim();
    const data = await this.load();
    const find = (agency: string, id: string) =>
      data.dataflows.find(
        (flow) =>
          flow.agency === agency && flow.id.toUpperCase() === id.toUpperCase(),
      );

    const explicit =
      /^([A-Za-z0-9_.-]+)[,:]([A-Za-z0-9_@.-]+?)(?:[,(]([0-9.]*)\)?)?$/.exec(
        ref,
      );
    if (explicit) {
      const [, agency, id, version] = explicit;
      // Trust explicit references even when the catalogue does not list them (e.g. offline fallback).
      return (
        find(agency, id) ?? {
          agency,
          id,
          version: version ?? "",
          name: id,
          description: "",
          topics: [],
          subtopics: [],
        }
      );
    }

    const alias = findAlias(ref);
    if (alias) {
      return (
        find(alias.agency, alias.id) ?? {
          agency: alias.agency,
          id: alias.id,
          version: "",
          name: alias.name,
          description: alias.summary ?? "",
          topics: [],
          subtopics: [],
          alias: alias.alias,
        }
      );
    }

    const upper = ref.toUpperCase();
    const exact = data.dataflows.filter(
      (flow) => flow.id.toUpperCase() === upper,
    );
    if (exact.length === 1) return exact[0];

    const bySuffix = data.dataflows.filter(
      (flow) => flow.id.toUpperCase().split("@").pop() === upper,
    );
    if (bySuffix.length === 1) return bySuffix[0];
    if (bySuffix.length > 1) {
      throw new OecdError(
        `"${reference}" matches ${bySuffix.length} dataflows. Use the full dataflow ID.`,
        undefined,
        [
          `Candidates: ${bySuffix
            .slice(0, 10)
            .map((flow) => `${flow.id} (${flow.name})`)
            .join("; ")}`,
        ],
      );
    }

    const { results } = await this.search(ref.replace(/[@_]/g, " "), {
      limit: 5,
    });
    throw new OecdError(`Unknown dataflow "${reference}".`, undefined, [
      results.length > 0
        ? `Did you mean: ${results.map(({ dataflow }) => `${dataflow.id} (${dataflow.name})`).join("; ")}?`
        : "Use search_dataflows to find the dataflow ID.",
    ]);
  }
}

export function topicNames(dataflow: Dataflow, topics: Topic[]): string[] {
  return dataflow.topics.map(
    (id) => topics.find((topic) => topic.id === id)?.name ?? id,
  );
}

function parseTopics(schemeMessage: any): Topic[] {
  const scheme = schemeMessage?.data?.categorySchemes?.[0];
  return (scheme?.categories ?? []).map((category: any) => ({
    id: category.id,
    name: cleanText(category.name ?? category.id),
    subtopics: (category.categories ?? []).map((sub: any) => ({
      id: sub.id,
      name: cleanText(sub.name ?? sub.id),
    })),
  }));
}

function fallbackCatalog(): CatalogData {
  const seen = new Set<string>();
  const dataflows: Dataflow[] = [];
  for (const entry of ALIASES) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    dataflows.push({
      agency: entry.agency,
      id: entry.id,
      version: "",
      name: entry.name,
      description: entry.summary ?? "",
      topics: [],
      subtopics: [],
      alias: entry.alias,
    });
  }
  return {
    source: "fallback",
    fetchedAt: new Date().toISOString(),
    dataflows,
    topics: [],
  };
}

/** Reduce simple English plurals so that "prices" and "price" match each other. */
function singular(token: string): string {
  if (token.length <= 3 || token.endsWith("ss")) return token;
  if (/(x|ch|sh|ss)es$/.test(token)) return token.slice(0, -2);
  return token.endsWith("s") ? token.slice(0, -1) : token;
}

function tokenize(text: string): string[] {
  const tokens = text
    .split(/[^a-z0-9&]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token))
    .map(singular);
  return [...new Set(tokens)];
}

const wordPatterns = new Map<string, RegExp>();

/** Matches the term as a whole word, allowing a plural ending. */
function wholeWord(term: string): RegExp {
  let pattern = wordPatterns.get(term);
  if (!pattern) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    pattern = new RegExp(`(^|[^a-z0-9])${escaped}(s|es)?($|[^a-z0-9])`);
    wordPatterns.set(term, pattern);
  }
  return pattern;
}

function scoreText(entry: IndexEntry, term: string): number {
  let score = 0;
  if (entry.dataflow.alias?.toLowerCase() === term) score = 30;
  const at = entry.name.indexOf(term);
  if (at >= 0) {
    const wordStart = at === 0 || !/[a-z0-9]/.test(entry.name[at - 1]);
    const nameScore = wholeWord(term).test(entry.name) ? 10 : wordStart ? 7 : 5;
    score = Math.max(score, nameScore);
  }
  if (score < 5 && entry.id.includes(term)) score = 5;
  if (score < 3 && entry.topics.includes(term)) score = 3;
  if (score < 2 && entry.description.includes(term)) score = 2;
  return score;
}

function scoreToken(entry: IndexEntry, token: string): number {
  let best = scoreText(entry, token);
  for (const synonym of SYNONYMS[token] ?? []) {
    best = Math.max(best, scoreText(entry, synonym) * 0.8);
  }
  return best;
}
