/**
 * Prompt templates: reusable starting points for common analyses.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { COUNTRY_GROUPS } from "./guides.js";

const STEPS = `Work through these steps with the OECD tools:
1. search_dataflows to find candidate dataflows; prefer the one whose title matches the indicator most directly.
2. get_data_structure to learn the dimensions, the available values and OECD's default selection.
3. query_data with \`filters\` keyed by dimension ID. Fix the measure, unit and adjustment so that only comparable series are returned.
4. Cite the explorer_url from the result as the source, and state the unit and the period of every figure.`;

/** "Nordic", "G7" or "swe, nor" -> ["SWE", "NOR"]. */
export function parseCountries(input: string): string[] {
  const group = COUNTRY_GROUPS[input.trim().toLowerCase()];
  if (group) return group;
  return input
    .split(/[,;+\s]+/)
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean);
}

function user(text: string) {
  return {
    messages: [
      { role: "user" as const, content: { type: "text" as const, text } },
    ],
  };
}

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "analyze_economic_trend",
    {
      title: "Analyze a trend over time",
      description:
        "Analyze how an indicator has developed over time in one or more countries.",
      argsSchema: {
        indicator: z
          .string()
          .describe(
            'Indicator to analyze, e.g. "GDP growth", "inflation", "unemployment rate"',
          ),
        countries: z
          .string()
          .describe('Country codes or a group, e.g. "USA,GBR,DEU" or "Nordic"'),
        time_period: z
          .string()
          .optional()
          .describe('Period to cover, e.g. "2015-2024"'),
      },
    },
    ({ indicator, countries, time_period }) => {
      const codes = parseCountries(countries);
      const years = time_period?.match(/(\d{4})\D+(\d{4})/);
      return user(`Analyze the trend in ${indicator} for ${codes.join(", ")}${time_period ? ` during ${time_period}` : ""}.

${STEPS}

For step 3 use REF_AREA = ${JSON.stringify(codes)}${years ? `, start_period "${years[1]}" and end_period "${years[2]}"` : " and a start_period that covers at least ten years"}.

Then describe the overall direction, turning points, the latest value and how the countries differ. Flag breaks in series and provisional or estimated values (OBS_STATUS).`);
    },
  );

  server.registerPrompt(
    "compare_countries",
    {
      title: "Compare countries",
      description:
        "Compare an indicator across countries for one year or the latest available period.",
      argsSchema: {
        indicator: z
          .string()
          .describe(
            'Indicator to compare, e.g. "GDP per capita", "life expectancy"',
          ),
        countries: z
          .string()
          .describe('Country codes or a group, e.g. "SWE,NOR,DNK" or "G7"'),
        year: z
          .string()
          .optional()
          .describe("Year to compare; the latest available if omitted"),
      },
    },
    ({ indicator, countries, year }) => {
      const codes = parseCountries(countries);
      return user(`Compare ${indicator} across ${codes.join(", ")}${year ? ` in ${year}` : " for the latest available period"}.

${STEPS}

For step 3 use REF_AREA = ${JSON.stringify(codes)} and ${year ? `start_period and end_period "${year}"` : "last_n_observations 1"}.

Present a ranked table (country, value, period), note the OECD average if the dataflow has one, and point out countries whose latest period differs from the others.`);
    },
  );

  server.registerPrompt(
    "get_latest_statistics",
    {
      title: "Latest statistics",
      description:
        "Get the most recent figures for a topic, for one country or for all countries.",
      argsSchema: {
        topic: z
          .string()
          .describe('Topic, e.g. "unemployment", "inflation", "house prices"'),
        country: z
          .string()
          .optional()
          .describe('Country code, e.g. "SWE"; all countries if omitted'),
      },
    },
    ({ topic, country }) =>
      user(`Report the latest OECD statistics on ${topic}${country ? ` for ${country.toUpperCase()}` : ""}.

${STEPS}

For step 3 use last_n_observations 2${country ? ` and REF_AREA = "${country.toUpperCase()}"` : ""}, so that the change from the previous period can be shown.

Give the latest value with its period and unit, the change from the previous period, and whether the figure is provisional.`),
  );

  server.registerPrompt(
    "explore_dataset",
    {
      title: "Explore a dataset",
      description:
        "Guided tour of one OECD dataflow: what it contains and how to query it.",
      argsSchema: {
        dataflow_id: z
          .string()
          .describe(
            'Dataflow ID or alias, e.g. "QNA", "CLI", "DSD_SHA@DF_SHA"',
          ),
      },
    },
    ({ dataflow_id }) =>
      user(`Explore the OECD dataflow "${dataflow_id}".

1. Call get_data_structure for "${dataflow_id}".
2. Call query_data for "${dataflow_id}" with the \`defaults\` from the structure as \`filters\` and last_n_observations 3 to see real rows.

Then explain what the dataflow measures, each dimension with a few example values, the time coverage and countries, and give three example query_data calls for typical questions.`),
  );

  server.registerPrompt(
    "find_data_for_question",
    {
      title: "Find data for a question",
      description:
        "Find the OECD dataflow that best answers a research question.",
      argsSchema: {
        question: z
          .string()
          .describe(
            'The question, e.g. "How has health spending changed in Europe?"',
          ),
      },
    },
    ({ question }) =>
      user(`Find OECD data that answers: "${question}"

1. Call search_dataflows two or three times with different keywords taken from the question (OECD titles use terms such as "expenditure", "indicators", "by sex and age").
2. Call get_data_structure for the one or two best candidates to check that they contain the needed measure, countries and years.

Recommend one dataflow, explain why it fits, name the filters that answer the question and mention limitations (coverage, breaks, last update).`),
  );

  server.registerPrompt(
    "build_filter",
    {
      title: "Build a filter",
      description:
        "Help constructing the filters for a query against a specific dataflow.",
      argsSchema: {
        dataflow_id: z.string().describe("Dataflow ID or alias"),
        countries: z
          .string()
          .optional()
          .describe('Country codes or a group, e.g. "SWE,NOR" or "Nordic"'),
        indicator: z
          .string()
          .optional()
          .describe("The measure or indicator wanted, in plain words"),
      },
    },
    ({ dataflow_id, countries, indicator }) => {
      const codes = countries ? parseCountries(countries) : [];
      return user(`Build the filters for a query against the OECD dataflow "${dataflow_id}"${indicator ? ` for "${indicator}"` : ""}${codes.length ? ` covering ${codes.join(", ")}` : ""}.

1. Call get_data_structure for "${dataflow_id}".
2. For every dimension decide which value fits; use get_dimension_values with \`search\` for dimensions with many values${indicator ? ` (search for "${indicator}")` : ""}.
3. Test with query_data using the \`filters\` object and last_n_observations 3.

Show the final \`filters\` object, explain each choice in one line, and list dimensions that were deliberately left open.`);
    },
  );

  server.registerPrompt(
    "nordic_comparison",
    {
      title: "Nordic comparison",
      description:
        "Compare Denmark, Finland, Iceland, Norway and Sweden on an indicator.",
      argsSchema: {
        indicator: z
          .string()
          .describe(
            'Indicator to compare, e.g. "employment rate", "R&D spending"',
          ),
        year: z
          .string()
          .optional()
          .describe("Year to compare; the latest available if omitted"),
      },
    },
    ({ indicator, year }) =>
      user(`Compare the Nordic countries on ${indicator}${year ? ` in ${year}` : " for the latest available period"}.

${STEPS}

For step 3 use REF_AREA = ${JSON.stringify(COUNTRY_GROUPS.nordic)} and ${year ? `start_period and end_period "${year}"` : "last_n_observations 1"}. Add the OECD aggregate to REF_AREA if the dataflow has one.

Present a ranked table and comment on the spread between the countries and on how they compare with the OECD average.`),
  );
}
