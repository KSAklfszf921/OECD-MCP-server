const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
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
