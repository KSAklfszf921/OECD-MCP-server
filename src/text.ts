const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  euro: "€",
  deg: "°",
  eacute: "é",
  egrave: "è",
  uuml: "ü",
  ouml: "ö",
  auml: "ä",
};

/**
 * OECD titles and descriptions contain HTML. Reduce them to plain,
 * single-spaced text and optionally truncate at a word boundary.
 */
export function cleanText(input: unknown, maxLength?: number): string {
  if (typeof input !== "string") return "";
  let text = input
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(Number.parseInt(code, 16)),
    )
    .replace(
      /&([a-z]+);/gi,
      (match, name) => ENTITIES[name.toLowerCase()] ?? match,
    )
    .replace(/\s+/g, " ")
    .trim();
  if (maxLength && text.length > maxLength) {
    const cut = text.lastIndexOf(" ", maxLength);
    text = `${text.slice(0, cut > maxLength * 0.6 ? cut : maxLength).trimEnd()}…`;
  }
  return text;
}
