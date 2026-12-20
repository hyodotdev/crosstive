// The site's data: everything here is read from a file another tool also
// reads, so the pages, `llms.txt`, and `audit:docs` cannot disagree.

import cards from "virtual:release-cards";

import nav from "../content/nav.json";
import versions from "../../../crosstive-versions.json";
import site from "../site.json";

/** One sidebar group; `tab` names the header tab whose sidebar shows it. */
export type NavSection = { tab: string; title: string; pages: string[] };

/** A release note; the build turns the Markdown of its texts into HTML. */
export type ReleaseCard = {
  /** Stable anchor: kebab-case, ending in the date. */
  id: string;
  /** Release day as `YYYY-MM-DD`. */
  date: string;
  title: string;
  /** HTML. */
  summary: string;
  /** HTML of a code block that shows the main change. */
  example?: string;
  /** The items are HTML. */
  sections: { title: string; items: string[] }[];
  /** The one version every package of the release is published at. */
  version: string;
  /** npm names of the packages the release publishes. */
  packages: string[];
};

export { cards, site, versions };
export const sections: NavSection[] = nav;
export const sectionOf = (id: string) =>
  sections.find((section) => section.pages.includes(id));
/** Header tabs, in the order `nav.json` first names them. */
export const tabs = [...new Set(sections.map((section) => section.tab))];

/** True until the first release replaces the placeholder version. */
export const unreleased = Object.values(versions).every(
  (version) => version === "0.0.0",
);
