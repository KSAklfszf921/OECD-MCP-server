/**
 * Dataflow structures: the ordered dimensions of a dataset, the codes that
 * actually have data, the time coverage and the attributes. Also turns named
 * filters into the positional SDMX key the API expects.
 */

import type { Dataflow } from "./catalog.js";
import { OecdError } from "./http-client.js";
import { cleanText } from "./text.js";

export interface Code {
  id: string;
  name: string;
}

export interface Dimension {
  id: string;
  name: string;
  /** 1-based position in the SDMX key. */
  position: number;
  /** Codes with data in this dataflow, in codelist order. */
  codes: Code[];
}

export interface DataStructure {
  agency: string;
  id: string;
  version: string;
  name: string;
  description: string;
  dimensions: Dimension[];
  timeDimension: string;
  timeRange?: { start: string; end: string };
  attributes: Code[];
  observationCount?: number;
  lastUpdated?: string;
  /** Default selection used by OECD Data Explorer, e.g. { FREQ: "M", MEASURE: "LI" }. */
  defaults: Record<string, string>;
}

export type Filters = Record<string, string | string[]>;

const URN = /=([^:]+):([^(]+)\(([^)]*)\)(?:\.(.+))?$/;

function urnKey(urn: unknown): string | undefined {
  const match = typeof urn === "string" ? URN.exec(urn) : null;
  return match ? `${match[1]}:${match[2]}(${match[3]})` : undefined;
}

/** Parse the response of /dataflow/{agency}/{id}/{version}?references=all. */
export function parseStructure(
  message: any,
  fallback: Dataflow,
): DataStructure {
  const data = message?.data ?? {};
  const flow = data.dataflows?.[0] ?? {};
  const components = data.dataStructures?.[0]?.dataStructureComponents;
  if (!components?.dimensionList?.dimensions) {
    throw new OecdError(`OECD returned no data structure for ${fallback.id}.`);
  }

  const codelists = new Map<string, Code[]>();
  for (const list of data.codelists ?? []) {
    codelists.set(
      `${list.agencyID}:${list.id}(${list.version})`,
      (list.codes ?? []).map((code: any) => ({
        id: String(code.id),
        name: cleanText(code.name ?? code.id),
      })),
    );
  }

  const concepts = new Map<string, { name: string; enumeration?: string }>();
  for (const scheme of data.conceptSchemes ?? []) {
    for (const concept of scheme.concepts ?? []) {
      concepts.set(`${scheme.agencyID}:${scheme.id}.${concept.id}`, {
        name: cleanText(concept.name ?? concept.id),
        enumeration: concept.coreRepresentation?.enumeration,
      });
      if (!concepts.has(concept.id))
        concepts.set(concept.id, {
          name: cleanText(concept.name ?? concept.id),
          enumeration: concept.coreRepresentation?.enumeration,
        });
    }
  }
  const conceptOf = (component: any) => {
    const match = URN.exec(component.conceptIdentity ?? "");
    return (
      (match && concepts.get(`${match[1]}:${match[2]}.${match[4]}`)) ||
      concepts.get(component.id)
    );
  };

  // The "Actual" constraint lists what has data; "Allowed" is the fallback.
  const constraints: any[] = data.contentConstraints ?? [];
  const constraint =
    constraints.find((item) => item.type === "Actual") ??
    constraints.find((item) => item.type === "Allowed");
  const available = new Map<string, Set<string>>();
  let timeRange: DataStructure["timeRange"];
  for (const region of constraint?.cubeRegions ?? []) {
    if (region.isIncluded === false) continue;
    for (const keyValue of region.keyValues ?? []) {
      if (keyValue.timeRange) {
        const start = String(
          keyValue.timeRange.startPeriod?.period ?? "",
        ).slice(0, 10);
        const end = String(keyValue.timeRange.endPeriod?.period ?? "").slice(
          0,
          10,
        );
        if (start && end) timeRange = { start, end };
      } else if (Array.isArray(keyValue.values)) {
        const set = available.get(keyValue.id) ?? new Set<string>();
        for (const value of keyValue.values) set.add(String(value));
        available.set(keyValue.id, set);
      }
    }
  }

  const dimensions: Dimension[] = [...components.dimensionList.dimensions]
    .sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0))
    .map((dimension: any, index: number) => {
      const concept = conceptOf(dimension);
      const listKey =
        urnKey(dimension.localRepresentation?.enumeration) ??
        urnKey(concept?.enumeration);
      const allCodes = (listKey && codelists.get(listKey)) || [];
      const allowed = available.get(dimension.id);
      let codes = allowed
        ? allCodes.filter((code) => allowed.has(code.id))
        : allCodes;
      if (allowed && codes.length < allowed.size) {
        // Codes named by the constraint but missing from the codelist.
        const known = new Set(codes.map((code) => code.id));
        codes = [
          ...codes,
          ...[...allowed]
            .filter((id) => !known.has(id))
            .map((id) => ({ id, name: id })),
        ];
      }
      return {
        id: dimension.id,
        name: concept?.name ?? dimension.id,
        position: index + 1,
        codes,
      };
    });

  const defaults: Record<string, string> = {};
  const annotations: any[] = flow.annotations ?? [];
  const defaultAnnotation = annotations.find(
    (item) => item.type === "DEFAULT",
  )?.title;
  if (typeof defaultAnnotation === "string") {
    for (const part of defaultAnnotation.split(",")) {
      const [key, value] = part.split("=");
      if (key && value && dimensions.some((dimension) => dimension.id === key))
        defaults[key] = value;
    }
  }

  const observationCount = Number(
    constraint?.annotations?.find((item: any) => item.id === "obs_count")
      ?.title,
  );

  return {
    agency: flow.agencyID ?? fallback.agency,
    id: flow.id ?? fallback.id,
    version: flow.version ?? fallback.version,
    name: cleanText(flow.name ?? fallback.name),
    description: cleanText(flow.description ?? fallback.description, 1500),
    dimensions,
    timeDimension:
      components.dimensionList.timeDimensions?.[0]?.id ?? "TIME_PERIOD",
    timeRange,
    attributes: (components.attributeList?.attributes ?? []).map(
      (attribute: any) => ({
        id: attribute.id,
        name: conceptOf(attribute)?.name ?? attribute.id,
      }),
    ),
    observationCount: Number.isFinite(observationCount)
      ? observationCount
      : undefined,
    lastUpdated:
      typeof constraint?.validFrom === "string"
        ? constraint.validFrom
        : undefined,
    defaults,
  };
}

export interface BuiltKey {
  key: string;
  /** Human-readable remarks, e.g. names that were translated to codes. */
  notes: string[];
}

const KEY_CHARS = /^[A-Za-z0-9_\-.+*@]*$/;

function isWildcard(value: string): boolean {
  return value === "" || value === "*" || value.toLowerCase() === "all";
}

function matchCode(dimension: Dimension, raw: string, notes: string[]): string {
  const value = raw.trim();
  if (dimension.codes.length === 0) return value; // Nothing to validate against.

  const lower = value.toLowerCase();
  const byId = dimension.codes.find((code) => code.id.toLowerCase() === lower);
  if (byId) return byId.id;

  const byName = dimension.codes.filter(
    (code) => code.name.toLowerCase() === lower,
  );
  if (byName.length === 1) {
    notes.push(`${dimension.id}: "${value}" was read as code ${byName[0].id}.`);
    return byName[0].id;
  }

  const similar = dimension.codes.filter(
    (code) =>
      code.id.toLowerCase().includes(lower) ||
      code.name.toLowerCase().includes(lower),
  );
  const shown = (similar.length > 0 ? similar : dimension.codes).slice(0, 12);
  throw new OecdError(
    `"${value}" is not an available value of dimension ${dimension.id} (${dimension.name}).`,
    undefined,
    [
      `${similar.length > 0 ? "Closest matches" : "Available values include"}: ${shown.map((code) => `${code.id} (${code.name})`).join(", ")}${dimension.codes.length > shown.length ? ", …" : ""}`,
      `Use get_dimension_values with dimension "${dimension.id}" to search all ${dimension.codes.length} values.`,
    ],
  );
}

function describeOrder(structure: DataStructure): string {
  return `Dimension order: ${structure.dimensions.map((dimension) => dimension.id).join(".")}`;
}

/** Build an SDMX key from named filters, e.g. { REF_AREA: ["SWE", "NOR"], FREQ: "Q" }. */
export function buildKeyFromFilters(
  structure: DataStructure,
  filters: Filters,
): BuiltKey {
  const notes: string[] = [];
  const selected = new Map<string, string[]>();

  for (const [name, raw] of Object.entries(filters)) {
    const wanted = name.trim().toUpperCase();
    const dimension = structure.dimensions.find(
      (item) => item.id.toUpperCase() === wanted,
    );
    if (!dimension) {
      const isTime =
        wanted === structure.timeDimension.toUpperCase() ||
        wanted === "TIME" ||
        wanted === "YEAR";
      throw new OecdError(
        `"${name}" is not a dimension of ${structure.id}.`,
        undefined,
        [
          isTime
            ? "Select time with start_period and end_period, not with a filter."
            : `Dimensions: ${structure.dimensions.map((item) => `${item.id} (${item.name})`).join(", ")}.`,
        ],
      );
    }
    const values = (Array.isArray(raw) ? raw : String(raw).split(/[+,]/)).map(
      (value) => String(value).trim(),
    );
    if (values.some(isWildcard)) continue;
    selected.set(dimension.id, [
      ...new Set(values.map((value) => matchCode(dimension, value, notes))),
    ]);
  }

  const parts = structure.dimensions.map((dimension) =>
    (selected.get(dimension.id) ?? []).join("+"),
  );
  return {
    key: parts.every((part) => part === "") ? "all" : parts.join("."),
    notes,
  };
}

/** Validate and normalise a positional SDMX key such as "SWE+NOR.Q..". */
export function normalizeKey(
  structure: DataStructure,
  rawKey: string,
): BuiltKey {
  const notes: string[] = [];
  const trimmed = rawKey.trim();
  if (isWildcard(trimmed)) return { key: "all", notes };
  if (!KEY_CHARS.test(trimmed)) {
    throw new OecdError(`Invalid filter "${rawKey}".`, undefined, [
      "A filter may only contain letters, digits and the characters . + _ - @",
      describeOrder(structure),
    ]);
  }

  const parts = trimmed.split(".");
  const expected = structure.dimensions.length;
  if (parts.length > expected) {
    throw new OecdError(
      `The filter has ${parts.length} positions but ${structure.id} has ${expected} dimensions.`,
      undefined,
      [
        describeOrder(structure),
        "Tip: pass `filters` as an object keyed by dimension ID instead of a positional string.",
      ],
    );
  }
  if (parts.length < expected) {
    notes.push(
      `The filter had ${parts.length} of ${expected} positions; the remaining dimensions were left open.`,
    );
    while (parts.length < expected) parts.push("");
  }

  const normalized = parts.map((part, index) => {
    if (isWildcard(part)) return "";
    const dimension = structure.dimensions[index];
    return [
      ...new Set(
        part
          .split("+")
          .filter((value) => value !== "")
          .map((value) => matchCode(dimension, value, notes)),
      ),
    ].join("+");
  });
  return {
    key: normalized.every((part) => part === "") ? "all" : normalized.join("."),
    notes,
  };
}

/** A key template with dimension names, e.g. "{REF_AREA}.{FREQ}.{MEASURE}". */
export function keyTemplate(structure: DataStructure): string {
  return structure.dimensions.map((dimension) => `{${dimension.id}}`).join(".");
}
