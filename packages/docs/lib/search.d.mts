export type Entry = {
  tab: string;
  page: string;
  href: string;
  heading: string;
  text: string;
};
export function termsOf(query: string): string[];
export function search(
  entries: Entry[],
  query: string,
  limit?: number,
): Entry[];
export function highlight(
  text: string,
  query: string,
): { text: string; match: boolean }[];
export function excerpt(text: string, query: string, length?: number): string;
