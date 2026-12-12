import { renderToString } from "react-dom/server";

import { App } from "./App";
import { all, loadPage } from "./pages";
import { site } from "./site";

/** Route of the page served for an address with no page. */
export const NOT_FOUND = "/404";

/** Every route the prerenderer writes. */
export const routes = all.map((page) => page.route);

const escape = (text: string) =>
  text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/"/gu, "&quot;");

/** The HTML of one page and the tags that describe it. */
export async function render(
  route: string,
): Promise<{ html: string; head: string }> {
  const page = await loadPage(route);
  if (!page) throw new Error(`No page at ${route}`);
  const { title, description } = page.meta;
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
    `<meta property="og:type" content="article" />`,
  ].join("\n    ");
  return { html: renderToString(<App page={page} />), head };
}
