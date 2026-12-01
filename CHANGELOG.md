# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [5.0.0] - 2026-12-01

A rewrite of the server around the live OECD catalogue. Version 4 could only
reach 42 hard-coded datasets, 12 of which OECD has since retired or moved.

### Added

- **The full OECD catalogue.** All ~1,500 dataflows on `sdmx.oecd.org` are
  fetched live (and cached), instead of a hard-coded list of 42.
- **Real OECD categories.** `get_categories` returns OECD's own 16 topics and
  their subtopics with dataset counts. The previous 19 categories and their
  "500+ datasets" figures were invented.
- **Named filters.** `query_data` and `get_dataflow_url` accept
  `filters: {"REF_AREA": ["SWE", "NOR"], "FREQ": "Q"}`. The server puts the
  values in the right key positions, accepts exact names ("Sweden" → `SWE`) and
  rejects unknown dimensions or values with suggestions *before* calling OECD.
- **`get_dimension_values` tool** to list or search the codes of one dimension.
- **Accurate structures.** `get_data_structure` now uses the SDMX structure
  endpoint: all dimensions in key order, only the codes that actually have
  data, time coverage, observation count, last update and OECD's default
  selection.
- **Labelled, compact results.** `query_data` returns `columns` + `rows`,
  `constants` (values shared by every row, such as the unit), `labels`
  (code → name), `notes`, an `explorer_url` and the `api_url`.
- **Caching.** Catalogue, structures (24 h) and query results (1 h) are cached
  in memory and on disk (`~/.cache/oecd-mcp`), which matters because OECD
  allows only 60 downloads per hour per IP address.
- **Server instructions** sent during initialisation, so clients such as Claude
  Code and Codex know the workflow without reading a resource.
- **Tool titles and read-only annotations** on every tool.
- **Streamable HTTP transport** (`oecd-mcp --http`), stateless, with DNS
  rebinding protection, plus a `Dockerfile` and a `render.yaml` blueprint for
  hosting a remote endpoint (for claude.ai, ChatGPT and other URL-based clients).
- **Flexible dataflow IDs**: aliases (`QNA`, `CLI`, `CPI`, `EO`, …), full IDs
  (`DSD_NAMAIN1@DF_QNA`), short IDs (`DF_QNA`) and full references
  (`OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA,1.1`).
- New aliases: `CLI` (composite leading indicators, [#5]), `CPI`, `EO`, `NAAG`,
  `UNE_M`, `WAGES`, `LE`, `POP`, `PPP`, `REV`, `DAC1`, `BTS`, `GOV`.
- Configuration through environment variables (see the README).
- CI workflow (Node 20, 22, 24) and a daily contract test against the real
  OECD API that verifies every alias still exists.
- 68 unit tests that run offline against recorded OECD responses.

### Changed

- **Search is ranked.** `search_dataflows` matches every keyword against
  titles, IDs, categories and descriptions, understands plurals and common
  synonyms (inflation → consumer prices, spending → expenditure, GDP → national
  accounts) and can be limited to a category. Before, the whole query had to
  appear as one substring, so "GDP growth" found nothing.
- `last_n_observations` now means what SDMX means: the latest N observations
  *per series*. The total number of rows is capped separately by `limit`
  (default 200, max 2,000); when a result is cut, the most recent rows are kept
  and the response says so.
- Without a time range, `query_data` returns the latest 10 observations per
  series (1 for an unfiltered query) and says so in `notes`.
- A selection without data is an empty result with guidance, not an error.
- `get_dataflow_url` produces working OECD Data Explorer links
  (`df[ds]`/`df[id]`/`df[ag]`); the old `?df=QNA` links did not open anything.
- Rate limiting follows OECD's published limit (60 downloads per hour): HTTP 429
  is reported immediately with the current usage instead of being retried.
- Requires Node.js 20 or later.
- Dependencies: `@modelcontextprotocol/sdk` 1.32, `zod` 4, `express` 5.
  `node-fetch`, `cors` and `marked` are no longer needed.
- The npm package contains only `dist/` and documentation (57 kB instead of
  several MB of images and video).

### Fixed

- **stdio corruption:** the SDMX client logged to stdout, which breaks the
  JSON-RPC stream of stdio clients. All logging now goes to stderr.
- Positional filters with too few positions are padded instead of failing with
  "Not enough key values in query".
- The server version is read from `package.json` instead of being hard-coded in
  several places.
- The README's Codex configuration used `[mcp.oecd]`; the correct table is
  `[mcp_servers.oecd]`.
- `npm audit` reports no known vulnerabilities.

### Removed

- `search_indicators` (identical to `search_dataflows`) and
  `list_categories_detailed` (merged into `get_categories`).
- The legacy HTTP+SSE endpoints (`GET /sse`, `POST /message`) and the
  hand-written JSON-RPC handler. Use Streamable HTTP on `POST /mcp`.
- Aliases for dataflows OECD no longer publishes: `HEALTH_REAC`, `EAG_NEAC`,
  `EAG_GRAD_ENTR_RATE`, `REGION_ECONOM`, `REGION_LABOUR`, `RPPI`, `TISP`, `TIVA`,
  `ANHRS`, `LFS_SEXAGE_I_R` (use `UNE_M`), and the eight `DF_*` climate
  aliases (use the full ID, e.g. `DSD_FUA_CLIM@DF_LAND_TEMP`). `HPI` and `MIG`
  now point to their current dataflows. `MEI` still works and points to `CLI`.
- Unused assets and the outdated `PROJECT.md`.

### Migrating from 4.x

| 4.x | 5.0 |
| --- | --- |
| `search_indicators({indicator})` | `search_dataflows({query})` |
| `list_categories_detailed()` | `get_categories()` |
| `query_data({filter: "SWE.B1_GE.."})` | still works; prefer `filters: {REF_AREA: "SWE", ...}` |
| `last_n_observations: 100` to cap rows | `limit: 100` |
| Result: array of `{dimensions, value}` | Result: `{columns, rows, constants, labels, notes, …}` |
| `GET /sse` | `POST /mcp` (Streamable HTTP) |

## [4.0.0] - 2025-12-01

- Removed the Supabase cache; all data is fetched directly from the OECD API.

[5.0.0]: https://github.com/isakskogstad/OECD-MCP/blob/main/CHANGELOG.md#500---2026-12-01
[4.0.0]: https://www.npmjs.com/package/oecd-mcp/v/4.0.0
[#5]: https://github.com/isakskogstad/OECD-MCP/issues/5
