/**
 * Short, memorable aliases for frequently used OECD dataflows.
 *
 * The full catalogue (about 1,500 dataflows) is always fetched live from OECD;
 * these aliases are only a convenience on top of it, plus the offline fallback
 * when the catalogue cannot be reached. `npm run test:live` verifies that every
 * entry still exists upstream.
 */

export interface DataflowAlias {
  alias: string;
  agency: string;
  id: string;
  name: string;
  /** One-line summary; present for entries listed by get_popular_datasets. */
  summary?: string;
}

export const ALIASES: DataflowAlias[] = [
  // Economy
  {
    alias: "QNA",
    agency: "OECD.SDD.NAD",
    id: "DSD_NAMAIN1@DF_QNA",
    name: "Quarterly National Accounts",
    summary:
      "Quarterly GDP and its components (expenditure, output and income approach).",
  },
  {
    alias: "NAAG",
    agency: "OECD.SDD.NAD",
    id: "DSD_NAAG@DF_NAAG_I",
    name: "National Accounts at a Glance: GDP",
    summary:
      "Annual GDP, GDP per capita and growth rates, comparable across countries.",
  },
  {
    alias: "CLI",
    agency: "OECD.SDD.STES",
    id: "DSD_STES@DF_CLI",
    name: "Composite leading indicators",
    summary:
      "Monthly composite leading indicators (CLI) plus business and consumer confidence.",
  },
  {
    alias: "BTS",
    agency: "OECD.SDD.STES",
    id: "DSD_STES@DF_BTS",
    name: "Business tendency surveys",
  },
  {
    alias: "CPI",
    agency: "OECD.SDD.TPS",
    id: "DSD_PRICES@DF_PRICES_ALL",
    name: "Consumer price indices (CPIs, HICPs)",
    summary: "Consumer prices and inflation, monthly, quarterly and annual.",
  },
  {
    alias: "EO",
    agency: "OECD.ECO.MAD",
    id: "DSD_EO@DF_EO",
    name: "OECD Economic Outlook",
    summary:
      "Latest OECD Economic Outlook: history and projections for GDP, inflation, unemployment, fiscal balances.",
  },
  {
    alias: "PPP",
    agency: "OECD.SDD.NAD",
    id: "DSD_NAMAIN10@DF_TABLE4",
    name: "Annual purchasing power parities and exchange rates",
    summary: "Purchasing power parities (PPP) and exchange rates, annual.",
  },
  {
    alias: "PDB_LV",
    agency: "OECD.SDD.TPS",
    id: "DSD_PDB@DF_PDB_LV",
    name: "Productivity levels",
    summary: "GDP per hour worked and per person employed.",
  },
  {
    alias: "HPI",
    agency: "OECD.SDD.TPS",
    id: "DSD_RHPI_TARGET@DF_RHPI_TARGET",
    name: "House price indices, headline indicators",
    summary: "National and regional house price indices.",
  },
  {
    alias: "FDI",
    agency: "OECD.DAF.INV",
    id: "DSD_FDI@DF_FDI_CTRY_IND_SUMM",
    name: "FDI by counterpart area and economic activity",
  },

  // Employment
  {
    alias: "UNE_M",
    agency: "OECD.SDD.TPS",
    id: "DSD_LFS@DF_IALFS_UNE_M",
    name: "Monthly unemployment rates",
    summary: "Harmonised unemployment rates by sex and age, monthly.",
  },
  {
    alias: "WAGES",
    agency: "OECD.ELS.SAE",
    id: "DSD_EARNINGS@AV_AN_WAGE",
    name: "Average annual wages",
    summary: "Average annual wages per full-time equivalent employee.",
  },
  {
    alias: "AVD_DUR",
    agency: "OECD.ELS.SAE",
    id: "DSD_DUR@DF_AVD_DUR",
    name: "Average duration of unemployment",
  },

  // Health
  {
    alias: "SHA",
    agency: "OECD.ELS.HD",
    id: "DSD_SHA@DF_SHA",
    name: "Health expenditure and financing",
    summary:
      "Health spending by financing scheme, function and provider (System of Health Accounts).",
  },
  {
    alias: "LE",
    agency: "OECD.ELS.HD",
    id: "DSD_HEALTH_STAT@DF_LE",
    name: "Life expectancy",
    summary: "Life expectancy at birth and at later ages, by sex.",
  },
  {
    alias: "HEALTH_STAT",
    agency: "OECD.ELS.HD",
    id: "DSD_HEALTH_STAT@DF_PHS",
    name: "Perceived health status",
  },

  // Education
  {
    alias: "EAG_FIN",
    agency: "OECD.EDU.IMEP",
    id: "DSD_EAG_UOE_FIN@DF_UOE_INDIC_FIN_PERSTUD",
    name: "Education expenditure per student",
    summary:
      "Education at a Glance: expenditure per student by level of education.",
  },

  // Society
  {
    alias: "IDD",
    agency: "OECD.WISE.INE",
    id: "DSD_WISE_IDD@DF_IDD",
    name: "Income distribution database",
    summary: "Income inequality (Gini coefficient) and poverty rates.",
  },
  {
    alias: "SOCX_AGG",
    agency: "OECD.ELS.SPD",
    id: "DSD_SOCX_AGG@DF_SOCX_AGG",
    name: "Social expenditure aggregates",
    summary: "Public and private social spending by policy area.",
  },
  {
    alias: "POP",
    agency: "OECD.ELS.SAE",
    id: "DSD_POPULATION@DF_POP_HIST",
    name: "Historical population data",
    summary: "Population by sex and age.",
  },
  {
    alias: "MIG",
    agency: "OECD.ELS.IMD",
    id: "DSD_MIG@DF_MIG",
    name: "International migration database",
    summary: "Migration flows and stocks by country of origin.",
  },
  {
    alias: "INCOME_INEQ",
    agency: "OECD.CFE.EDS",
    id: "DSD_REG_SOC@DF_INCOME_INEQ",
    name: "Income inequality - Regions",
  },

  // Taxation and government
  {
    alias: "REV",
    agency: "OECD.CTP.TPS",
    id: "DSD_REV_COMP_OECD@DF_RSOECD",
    name: "Revenue Statistics - OECD countries",
    summary:
      "Tax revenues by type of tax and level of government, also as % of GDP.",
  },
  {
    alias: "GOV",
    agency: "OECD.GOV.GIP",
    id: "DSD_GOV@DF_GOV_2025",
    name: "Government at a Glance 2025: main indicators",
  },
  {
    alias: "GOV_2023",
    agency: "OECD.GOV.GIP",
    id: "DSD_GOV@DF_GOV_2023",
    name: "Government at a Glance 2023: main indicators",
  },

  // Science, environment, trade, development
  {
    alias: "MSTI",
    agency: "OECD.STI.STP",
    id: "DSD_MSTI@DF_MSTI",
    name: "Main Science and Technology Indicators",
    summary: "R&D expenditure, researchers and patents.",
  },
  {
    alias: "ICT_IND",
    agency: "OECD.STI.DEP",
    id: "DSD_ICT_HH_IND@DF_IND",
    name: "ICT access and usage by individuals",
  },
  {
    alias: "PAT_DEV",
    agency: "OECD.ENV.EPI",
    id: "DSD_PAT_DEV@DF_PAT_DEV",
    name: "Patents: technology development",
  },
  {
    alias: "GREEN_GROWTH",
    agency: "OECD.ENV.EPI",
    id: "DSD_GG@DF_GREEN_GROWTH",
    name: "Green growth indicators",
    summary:
      "Environmental and resource productivity, natural assets, environmental quality of life.",
  },
  {
    alias: "NAT_RES",
    agency: "OECD.SDD.NAD.SEEA",
    id: "DSD_NAT_RES@DF_NAT_RES",
    name: "Natural resources",
  },
  {
    alias: "AGR_OUTLOOK",
    agency: "OECD.TAD.ATM",
    id: "DSD_AGR@DF_OUTLOOK_2023_2032",
    name: "OECD-FAO Agricultural Outlook 2023-2032",
  },
  {
    alias: "TIS",
    agency: "OECD.SDD.TPS",
    id: "DSD_BOP@DF_TIS",
    name: "Trade in services",
  },
  {
    alias: "DAC1",
    agency: "OECD.DCD.FSD",
    id: "DSD_DAC1@DF_DAC1",
    name: "DAC1: Flows by provider",
    summary:
      "Official development assistance (ODA) and other flows by provider country.",
  },
  {
    alias: "DAC2A",
    agency: "OECD.DCD.FSD",
    id: "DSD_DAC2@DF_DAC2A",
    name: "DAC2A: Aid disbursements to countries and regions",
  },
  {
    alias: "DAC3A",
    agency: "OECD.DCD.FSD",
    id: "DSD_DAC2@DF_DAC3A",
    name: "DAC3A: Aid commitments to countries and regions",
  },
  {
    alias: "ODF",
    agency: "OECD.DCD.FSD",
    id: "DSD_DAC2@DF_ODF",
    name: "Official development finance",
  },

  // Kept for compatibility with oecd-mcp 4.x
  {
    alias: "MEI",
    agency: "OECD.SDD.STES",
    id: "DSD_STES@DF_CLI",
    name: "Composite leading indicators",
  },
];

const BY_ALIAS = new Map(ALIASES.map((entry) => [entry.alias, entry]));

export function findAlias(alias: string): DataflowAlias | undefined {
  return BY_ALIAS.get(alias.trim().toUpperCase());
}

/** Preferred alias for a dataflow, if it has one. */
export function aliasFor(agency: string, id: string): string | undefined {
  return ALIASES.find((entry) => entry.agency === agency && entry.id === id)
    ?.alias;
}

export const POPULAR_DATASETS: DataflowAlias[] = ALIASES.filter(
  (entry) => entry.summary,
);
