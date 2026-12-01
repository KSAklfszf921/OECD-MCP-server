/**
 * Static guidance served as MCP server instructions and resources.
 */

export const SERVER_INSTRUCTIONS = `OECD statistics (about 1,500 datasets, "dataflows") via the OECD SDMX API. Workflow: 1) search_dataflows to find a dataflow, 2) get_data_structure to see its dimensions and valid codes, 3) query_data with \`filters\` keyed by dimension ID, e.g. {"REF_AREA": ["SWE", "NOR"], "FREQ": "Q"}, plus start_period/end_period. Never guess codes. OECD allows only 60 downloads per hour: prefer one query covering several countries and years over many small ones.

Details:
- Discovery: search_dataflows takes short keywords ("unemployment rate", "health expenditure"); list_dataflows and get_categories browse by topic; get_popular_datasets lists aliases such as QNA, CLI, CPI, EO.
- A dataflow usually holds several measures, units and adjustments. Filter on them (the \`defaults\` from get_data_structure are a good start), otherwise unrelated series are mixed together. Use get_dimension_values to search long code lists.
- Countries are ISO 3166-1 alpha-3 codes (SWE, USA, DEU). Dimensions left out of \`filters\` stay open.
- In every query_data result read \`constants\` (values shared by all rows, including the unit), \`labels\` (code names) and \`notes\` before interpreting numbers. Without a time range only the latest observations per series are returned.
- Cite the \`explorer_url\` from the result as the source.
- Results are cached, so repeating an identical call does not use the OECD rate budget.`;

export const FILTER_GUIDE = `# Filtering OECD data

## Recommended: named filters

Pass \`filters\` to query_data as an object keyed by dimension ID. The server validates the values and builds the SDMX key.

    {"dataflow_id": "CLI", "filters": {"REF_AREA": ["USA", "DEU"], "FREQ": "M", "MEASURE": "LI"}, "start_period": "2024-01"}

- A value can be one code or a list of codes.
- Dimensions that are not mentioned are left open (all values).
- Exact names are accepted too ("Sweden" is read as SWE), but codes are safer.
- Time is not a filter: use start_period, end_period and last_n_observations.

## Alternative: positional SDMX key

\`filter\` takes the raw SDMX key: one position per dimension, in the order given by get_data_structure, separated by dots.

- \`+\` combines values in one position: SWE+NOR+DNK
- An empty position selects all values: USA.M.LI......
- Missing trailing positions are filled in automatically.

## Time periods

- Annual: 2023
- Quarterly: 2023-Q4
- Monthly: 2023-12
- last_n_observations returns the most recent N observations of every series (not N rows in total).

## When a query returns nothing

Every selected value exists in the dataflow, but not every combination has data. Leave more dimensions open, look at the returned rows, then narrow down.
`;

export const GLOSSARY = {
  dimensions: {
    REF_AREA:
      "Reference area: the country, region or aggregate an observation refers to.",
    FREQ: "Frequency of observation.",
    MEASURE: "What is measured (the indicator).",
    UNIT_MEASURE:
      "Unit of measure, e.g. percentage, index, national currency, US dollars.",
    ADJUSTMENT: "Seasonal and calendar adjustment of the series.",
    TRANSFORMATION:
      "Transformation applied, e.g. index, growth rate over the previous period or year.",
    PRICE_BASE:
      "Price base, e.g. current prices, constant prices, chain-linked volumes.",
    SEX: "Sex.",
    AGE: "Age group.",
    TIME_PERIOD:
      "Time period of the observation. Selected with start_period and end_period.",
  },
  attributes: {
    OBS_STATUS: {
      description: "Observation status.",
      common_codes: {
        A: "Normal value",
        B: "Time series break",
        D: "Definition differs",
        E: "Estimated value",
        F: "Forecast value",
        P: "Provisional value",
        M: "Missing value",
      },
    },
    UNIT_MULT: {
      description:
        "Unit multiplier as a power of ten: the value must be multiplied by 10^UNIT_MULT.",
      common_codes: {
        "0": "Units",
        "3": "Thousands",
        "6": "Millions",
        "9": "Billions",
      },
    },
    DECIMALS: "Number of decimals OECD displays for the value.",
    BASE_PER: "Base period of an index, e.g. 2015 = 100.",
  },
  frequencies: {
    A: "Annual",
    S: "Half-yearly",
    Q: "Quarterly",
    M: "Monthly",
    W: "Weekly",
    D: "Daily",
  },
  special_codes: {
    _T: "Total (all categories of the dimension).",
    _Z: "Not applicable.",
    _X: "Not specified / unallocated.",
    _U: "Unknown.",
    W: "World (in area dimensions).",
  },
  terms: {
    dataflow:
      "A dataset published by OECD, identified by an ID such as DSD_NAMAIN1@DF_QNA. Several dataflows can share one data structure (the part before @).",
    "data structure (DSD)":
      "The definition of the dimensions and attributes of a dataflow.",
    "SDMX key":
      "One position per dimension, separated by dots, selecting the series to return.",
    series:
      "A unique combination of dimension values; it has one observation per time period.",
    GDP: "Gross domestic product: the value of goods and services produced in a country in a period.",
    PPP: "Purchasing power parity: currency conversion rates that equalise price levels between countries.",
    CLI: "Composite leading indicator: designed to signal turning points in the business cycle early.",
    CPI: "Consumer price index: the usual measure of inflation.",
    ODA: "Official development assistance.",
  },
};

export const COUNTRIES = {
  note: "ISO 3166-1 alpha-3 codes used in the REF_AREA dimension. Coverage and aggregate codes differ between dataflows: check get_dimension_values for the dataflow you query.",
  oecd_members: {
    AUS: "Australia",
    AUT: "Austria",
    BEL: "Belgium",
    CAN: "Canada",
    CHL: "Chile",
    COL: "Colombia",
    CRI: "Costa Rica",
    CZE: "Czechia",
    DNK: "Denmark",
    EST: "Estonia",
    FIN: "Finland",
    FRA: "France",
    DEU: "Germany",
    GRC: "Greece",
    HUN: "Hungary",
    ISL: "Iceland",
    IRL: "Ireland",
    ISR: "Israel",
    ITA: "Italy",
    JPN: "Japan",
    KOR: "Korea",
    LVA: "Latvia",
    LTU: "Lithuania",
    LUX: "Luxembourg",
    MEX: "Mexico",
    NLD: "Netherlands",
    NZL: "New Zealand",
    NOR: "Norway",
    POL: "Poland",
    PRT: "Portugal",
    SVK: "Slovak Republic",
    SVN: "Slovenia",
    ESP: "Spain",
    SWE: "Sweden",
    CHE: "Switzerland",
    TUR: "Türkiye",
    GBR: "United Kingdom",
    USA: "United States",
  },
  key_partners: {
    ARG: "Argentina",
    BRA: "Brazil",
    BGR: "Bulgaria",
    CHN: "China",
    HRV: "Croatia",
    IND: "India",
    IDN: "Indonesia",
    PER: "Peru",
    ROU: "Romania",
    SAU: "Saudi Arabia",
    ZAF: "South Africa",
    THA: "Thailand",
  },
  common_aggregates: {
    OECD: "OECD total or average",
    EU27_2020: "European Union (27 countries, from 2020)",
    EA20: "Euro area (20 countries)",
    G7: "G7",
    G20: "G20",
    W: "World",
  },
  groups: {
    nordic: ["DNK", "FIN", "ISL", "NOR", "SWE"],
    baltic: ["EST", "LVA", "LTU"],
    g7: ["CAN", "FRA", "DEU", "ITA", "JPN", "GBR", "USA"],
    benelux: ["BEL", "NLD", "LUX"],
    dach: ["DEU", "AUT", "CHE"],
  },
};

export const COUNTRY_GROUPS: Record<string, string[]> = COUNTRIES.groups;
