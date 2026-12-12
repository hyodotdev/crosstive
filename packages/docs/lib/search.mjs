// Matches a query against the site's sections. The build lists the sections
// (`vite.config.ts`); the browser loads them when the search first opens.

/**
 * @typedef {object} Entry One section of a page, or a page's introduction.
 * @property {string} tab Header tab of the page.
 * @property {string} page Title of the page.
 * @property {string} href Route of the page, with the section's anchor.
 * @property {string} heading Heading of the section; empty for the introduction.
 * @property {string} text The section's text without Markdown.
 */

/** Results one page may take, so a long reference cannot fill the list. */
const PER_PAGE = 4;

/** Lowercase words of a query: `Kv.set launches` → `kv`, `set`, `launches`. */
export const termsOf = (query) =>
  query
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean);

/** How well `term` names `title`: as a word, as a word's start, or inside one. */
function titleScore(title, term) {
  // `SecureStore` is named by "secure store" too.
  const words = [
    ...termsOf(title),
    ...termsOf(title.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")),
  ];
  if (words.includes(term)) return 30;
  if (words.some((word) => word.startsWith(term))) return 20;
  return title.toLowerCase().includes(term) ? 8 : 0;
}

/** Zero when a term is missing, or when only the page's title has the terms. */
function score(entry, terms) {
  const text = entry.text.toLowerCase();
  let total = 0;
  let own = false;
  for (const term of terms) {
    const page = titleScore(entry.page, term);
    const heading = titleScore(entry.heading, term);
    const body = text.includes(term) ? 3 : 0;
    if (!page && !heading && !body) return 0;
    if (heading || body || !entry.heading) own = true;
    // A page's introduction stands for the page, so its title counts in full.
    total += (entry.heading ? page / 4 : page * 2) + heading + body;
  }
  return own ? total : 0;
}

/**
 * The entries that contain every word of `query`, best first.
 * @param {Entry[]} entries
 * @param {string} query
 * @returns {Entry[]}
 */
export function search(entries, query, limit = 20) {
  const terms = termsOf(query);
  if (terms.length === 0) return [];
  const taken = new Map();
  return entries
    .map((entry) => ({ entry, score: score(entry, terms) }))
    .filter((found) => found.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((found) => found.entry)
    .filter((entry) => {
      const count = (taken.get(entry.page) ?? 0) + 1;
      taken.set(entry.page, count);
      return count <= PER_PAGE;
    })
    .slice(0, limit);
}

/** `text` cut into parts, each marked when it is one of the query's words. */
export function highlight(text, query) {
  const terms = termsOf(query).sort((a, b) => b.length - a.length);
  if (terms.length === 0) return [{ text, match: false }];
  return text
    .split(new RegExp(`(${terms.join("|")})`, "iu"))
    .filter(Boolean)
    .map((part) => ({ text: part, match: terms.includes(part.toLowerCase()) }));
}

/** About `length` characters of `text` around the first word of the query. */
export function excerpt(text, query, length = 110) {
  const lower = text.toLowerCase();
  const found = termsOf(query)
    .map((term) => lower.indexOf(term))
    .filter((index) => index >= 0);
  const first = found.length > 0 ? Math.min(...found) : 0;
  let start = Math.max(0, first - 30);
  // Starts at a word.
  if (start > 0) start = text.indexOf(" ", start) + 1 || start;
  if (start > first) start = first;
  const end = Math.min(text.length, start + length);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}
