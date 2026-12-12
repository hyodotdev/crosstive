// Every page of the site, loaded through Vite. Titles and routes come with
// the first bundle; a page's HTML loads only when that page is shown.

import type { Page } from "../lib/content.mjs";
import type { Support } from "../lib/platforms.mjs";
import { sections } from "./site";

const metas = import.meta.glob<PageMeta>("../content/**/*.md", {
  query: "?meta",
  import: "default",
  eager: true,
});
const bodies = import.meta.glob<PageBody>("../content/**/*.md", {
  query: "?body",
  import: "default",
});
const markdown = import.meta.glob<string>("../content/**/*.md", {
  query: "?markdown",
  import: "default",
});
export type PageMeta = Omit<Page, "body"> & {
  /** Where a module works; only a module's page has it. */
  platforms?: Support[];
};
/** A heading the "On this page" list links to. */
export type Heading = { id: string; text: string; depth: number };
type PageBody = { html: string; headings: Heading[] };

const byId = new Map<string, PageMeta>(
  Object.values(metas).map((meta) => [meta.id, meta]),
);

/** Pages in sidebar order. A page missing from `nav.json` is a build error. */
export const ordered: PageMeta[] = [
  page("index"),
  ...sections.flatMap((section) => section.pages.map(page)),
];

/** Pages with a route and no place in the sidebar. */
const standalone: PageMeta[] = [page("404")];

/** Every page the site serves. */
export const all: PageMeta[] = [...ordered, ...standalone];

function page(id: string): PageMeta {
  const found = byId.get(id);
  if (!found)
    throw new Error(`The site needs content/${id}.md, which does not exist`);
  return found;
}

for (const id of byId.keys()) {
  if (!all.some((candidate) => candidate.id === id)) {
    throw new Error(`content/${id}.md is not listed in content/nav.json`);
  }
}

export const metaOf = page;
export const titleOf = (id: string) => page(id).title;
export const routeOf = (id: string) => page(id).route;

/** The page as Markdown, with its generated sections. */
export const markdownOf = (id: string) => markdown[`../content/${id}.md`]();

export type LoadedPage = { meta: PageMeta } & PageBody;

/** The page at `route` with its HTML, or `null` when no page has that route. */
export async function loadPage(route: string): Promise<LoadedPage | null> {
  const meta = all.find((candidate) => candidate.route === route);
  if (!meta) return null;
  return { meta, ...(await bodies[`../content/${meta.id}.md`]()) };
}
