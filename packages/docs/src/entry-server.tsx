import { renderToString } from "react-dom/server";

import { App } from "./App";
import { all, loadPage } from "./pages";
import { sectionOf, site } from "./site";

/** Route of the page served for an address with no page. */
export const NOT_FOUND = "/404";

/** Every route the prerenderer writes. */
export const routes = all.map((page) => page.route);

const escape = (text: string) =>
  text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/"/gu, "&quot;");

/** What a page's share image says; `null` for the first page's own one. */
export type ShareCard = {
  title: string;
  description: string;
  /** The page's tab. */
  label?: string;
  platforms: string[];
} | null;

/** Where a page's share image is served, below the site's root. */
export const shareImagePath = (route: string) =>
  `/share${route === "/" ? "/index" : route}.png`;

/** The HTML of one page, the tags that describe it, and its share image. */
export async function render(
  route: string,
): Promise<{ html: string; head: string; card?: ShareCard }> {
  const page = await loadPage(route);
  if (!page) throw new Error(`No page at ${route}`);
  const { id, title, description, platforms = [] } = page.meta;
  const fullTitle =
    route === "/" ? `${site.name}: ${site.tagline}` : `${title} · ${site.name}`;
  const canonical = `${site.url}${route === "/" ? "" : route}`;
  // The not-found page answers for every unknown address, so it has no URL of its own.
  if (route === NOT_FOUND) {
    const head = `<title>${escape(fullTitle)}</title>\n    <meta name="robots" content="noindex" />`;
    return { html: renderToString(<App page={page} />), head };
  }
  const head = [
    `<title>${escape(fullTitle)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${canonical}" />`,
    `<meta property="og:title" content="${escape(fullTitle)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:type" content="${route === "/" ? "website" : "article"}" />`,
    `<meta property="og:site_name" content="${site.name}" />`,
    `<meta property="og:image" content="${site.url}${shareImagePath(route)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escape(fullTitle)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ");
  const card: ShareCard =
    route === "/"
      ? null
      : {
          title,
          description,
          label: sectionOf(id)?.tab,
          platforms: platforms
            .filter(({ support }) => support !== "none")
            .map(({ name }) => name),
        };
  return { html: renderToString(<App page={page} />), head, card };
}
