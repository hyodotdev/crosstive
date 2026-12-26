// Reads the site's content from disk, for Node and Bun. The browser bundle
// gets the same pages through Vite instead (see `src/pages.ts`).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parsePage } from "./content.mjs";

export const docsRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const readJson = (root, relative) =>
  JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));

/** `site.json`: name, tagline, canonical origin, repository. */
export const readSite = (root = docsRoot) => readJson(root, "site.json");

/** `content/nav.json`: the sections and the page ids under each, in order. */
export const readNav = (root = docsRoot) => readJson(root, "content/nav.json");

/** Release cards, newest first. */
export const readUpdates = (root = docsRoot) =>
  readJson(root, "content/updates.json");

/** `crosstive schema --json` data, as `bun run generate` in this package wrote it. */
export const readCliSchema = (root = docsRoot) =>
  readJson(root, "src/generated/cli.json");

/** The components and colors of `@crosstive/ui`, which `bun run generate` wrote. */
export const readUi = (root = docsRoot) =>
  readJson(root, "src/generated/ui.json");

/** The source of a component's example. */
export const readUiExample = (component, root = docsRoot) =>
  fs.readFileSync(
    path.join(root, "../ui/examples", `${component}.tsx`),
    "utf8",
  );

/** Every page under `content/`, sorted by id. */
export function readPages(root = docsRoot) {
  const content = path.join(root, "content");
  const walk = (directory) =>
    fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return walk(entryPath);
      return entry.name.endsWith(".md") ? [entryPath] : [];
    });
  return walk(content)
    .map((file) => {
      const id = path
        .relative(content, file)
        .split(path.sep)
        .join("/")
        .slice(0, -3);
      return parsePage(id, fs.readFileSync(file, "utf8"));
    })
    .sort((left, right) => (left.id < right.id ? -1 : 1));
}

/** The generated API reference of the module directory `name`. */
export function readReference(name, root = docsRoot) {
  return fs.readFileSync(
    path.join(root, "../../modules", name, "generated/reference.md"),
    "utf8",
  );
}

/** The spec of the module directory `name`, as JSON. */
export const readSpec = (name, root = docsRoot) =>
  readJson(root, `../../modules/${name}/spec.ir.json`);

/** Directory names of the modules, in the order of the sidebar. */
export const readModuleNames = (root = docsRoot) =>
  readNav(root)
    .flatMap(({ pages }) => pages)
    .filter((id) => /^modules\/(?!index$)/u.test(id))
    .map((id) => id.replace("modules/", ""));

/** What a page's generated sections are rendered from. */
export const readSources = (root = docsRoot) => ({
  cli: readCliSchema(root),
  reference: (name) => readReference(name, root),
  spec: (name) => readSpec(name, root),
  modules: () => readModuleNames(root),
  ui: () => readUi(root),
  example: (component) => readUiExample(component, root),
});
