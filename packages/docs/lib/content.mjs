// The content model of the site: how a Markdown file becomes a page. The
// site, the prerenderer, `compile:ai`, and `audit:docs` all read pages
// through this file, so a route or a title is derived in one place.

/**
 * @typedef {object} Page
 * @property {string} id Path under `content/` without `.md`: `cli/build`.
 * @property {string} route URL path: `/cli/build`. An `index` page takes its directory.
 * @property {string} title
 * @property {string} description One sentence for search results and link previews.
 * @property {{kind: string, argument: string}[]} generated Generated sections the page ends with, from `generated:` in the front matter.
 * @property {string} body Markdown after the front matter.
 */

/** `cli/build` → `/cli/build`; `cli/index` → `/cli`; `index` → `/`. */
export function routeOf(id) {
  const route = `/${id}`.replace(/\/index$/u, "");
  return route === "" ? "/" : route;
}

/**
 * Splits a content file into its front matter and Markdown body. Front matter
 * is `key: value` lines between two `---` lines; nothing else is accepted.
 * @param {string} id
 * @param {string} raw
 * @returns {Page}
 */
export function parsePage(id, raw) {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n/u);
  if (!match) throw new Error(`content/${id}.md has no front matter`);
  const fields = {};
  for (const line of match[1].split("\n")) {
    const separator = line.indexOf(": ");
    if (separator < 1) {
      throw new Error(`content/${id}.md: front matter line "${line}"`);
    }
    fields[line.slice(0, separator)] = line.slice(separator + 2).trim();
  }
  for (const required of ["title", "description"]) {
    if (!fields[required]) {
      throw new Error(
        `content/${id}.md needs "${required}" in its front matter`,
      );
    }
  }
  const known = ["title", "description", "generated"];
  for (const key of Object.keys(fields)) {
    if (!known.includes(key)) {
      throw new Error(`content/${id}.md: unknown front matter key "${key}"`);
    }
  }
  const generated = (fields.generated ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [kind, ...argument] = item.split(" ");
      if (!(kind in GENERATED_SECTIONS)) {
        throw new Error(
          `content/${id}.md: unknown generated section "${kind}"`,
        );
      }
      return { kind, argument: argument.join(" ") };
    });
  return {
    id,
    route: routeOf(id),
    title: fields.title,
    description: fields.description,
    generated,
    body: raw.slice(match[0].length).trim(),
  };
}

/**
 * Sections a page can end with, listed in its front matter as
 * `generated: flags build, config`. Nobody writes these by hand.
 */
export const GENERATED_SECTIONS = Object.freeze({
  api: "Platforms and API reference of the module directory named, from its Rust spec",
  ui: "What to install for the @crosstive/ui component named, and its example; comes before the body",
  props:
    "The props of the @crosstive/ui component or type named, from its source",
  colors: "Colors of the @crosstive/ui theme, from its source",
  platforms: "Where every module works, from their Rust specs",
  flags: "Arguments and flags of the command named, from the CLI schema",
  config: "Keys of crosstive.json, from the CLI schema",
  "exit-codes": "Exit codes of the CLI",
  "error-codes": "Error codes of the CLI",
  findings: "Finding IDs of `crosstive doctor`",
});

/** Id of the page that ends with the release cards of `updates.json`. */
export const UPDATES_PAGE = "updates";

/** Id of the page that runs the example app. */
export const PLAYGROUND_PAGE = "playground";

/**
 * Names the headings of one page, in order. A text that comes again, such as
 * the `Errors` of a page and of its API reference, gets a number: `errors-2`.
 */
export function slugger() {
  const seen = new Map();
  return (text) => {
    const id = slug(text);
    const count = (seen.get(id) ?? 0) + 1;
    seen.set(id, count);
    return count === 1 ? id : `${id}-${count}`;
  };
}

/** `Info.plist keys` → `info-plist-keys`: the id of a heading. */
function slug(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/gu, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
}

/**
 * The arguments and flags of one command from `crosstive schema --json`:
 * arguments in the order they are typed, then flags by name.
 * @param {{properties: Record<string, any>, required?: string[]}} schema
 */
export function commandInputs(schema) {
  const required = schema.required ?? [];
  return Object.entries(schema.properties)
    .map(([key, property]) => ({
      key,
      positional: property["x-position"] !== undefined,
      position: property["x-position"] ?? Infinity,
      name: property["x-flag"] ?? `<${key}>`,
      type:
        property.type === "array"
          ? `${property.items.type}, repeatable`
          : property.type,
      choices: property.enum ?? property.items?.enum ?? [],
      required: required.includes(key),
      description: property.description ?? "",
    }))
    .sort((left, right) => left.position - right.position);
}

/** `crosstive create <dir> [flags]`: how the command is typed. */
export function usageOf(command, schema) {
  const inputs = commandInputs(schema).filter((input) => input.positional);
  const words = inputs.map((input) =>
    input.required ? input.name : `[${input.key}]`,
  );
  return ["crosstive", command, ...words, "[flags]"].join(" ");
}

/**
 * Git tag of a release, which its release page is named after. Every package
 * is released together at one version, so one tag names them all.
 */
export function releaseTag(version) {
  return `v${version}`;
}
