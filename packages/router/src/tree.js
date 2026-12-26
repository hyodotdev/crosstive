// Turns the files under `app/` into a tree of navigators and screens. Plain
// JavaScript, because Metro's config reads the same rules without a compiler.

/** @typedef {import("./tree").RouteNode} RouteNode */
/** @typedef {{ layout?: string, files: Map<string, string>, folders: Map<string, Folder> }} Folder */

class RouteError extends Error {
  name = "RouteError";
}

const SOURCE = /\.[jt]sx?$/;
const NOT_FOUND = "+not-found";
const LAYOUT = "_layout";
const GROUP = /^\(([^()[\]]+)\)$/;
const PARAM = /^\[([A-Za-z_][A-Za-z0-9_]*)\]$/;
const REST = /^\[\.\.\.([A-Za-z_][A-Za-z0-9_]*)\]$/;

/** The segments of a screen name a URL shows: no group, and no last `index`. */
const shown = (/** @type {string} */ name) => {
  const parts = name.split("/").filter((part) => !GROUP.test(part));
  if (parts.at(-1) === "index") parts.pop();
  return parts;
};

/** URL pattern of a screen name for React Navigation: `items/:id`, `docs/*`. */
const pattern = (/** @type {string} */ name) =>
  shown(name)
    .map((part) =>
      REST.test(part) ? "*" : part.replace(PARAM, (_, param) => `:${param}`),
    )
    .join("/");

function checkSegment(
  /** @type {string} */ segment,
  /** @type {string} */ key,
) {
  const valid =
    PARAM.test(segment) ||
    REST.test(segment) ||
    GROUP.test(segment) ||
    /^[^()[\]+:*?]+$/.test(segment);
  if (!valid) {
    throw new RouteError(
      `${key}: "${segment}" is not a route name. Use a plain name, [param], [...rest], or (group).`,
    );
  }
}

/** @returns {{ root: Folder, notFound?: string }} */
function readFolders(/** @type {readonly string[]} */ keys) {
  /** @type {Folder} */
  const root = { files: new Map(), folders: new Map() };
  /** @type {string | undefined} */
  let notFound;
  for (const key of [...keys].sort()) {
    if (!SOURCE.test(key) || /\.d\.ts$/.test(key)) continue;
    const parts = key.replace(/^\.\//, "").replace(SOURCE, "").split("/");
    const base = /** @type {string} */ (parts.pop());
    // `name.web.tsx` and `name.test.tsx` are not routes.
    if (base.replace(/^\[[^\]]*\]/, "").includes(".")) continue;
    let folder = root;
    for (const part of parts) {
      checkSegment(part, key);
      if (REST.test(part)) {
        throw new RouteError(
          `${key}: ${part} takes the rest of the URL, so it is a file, not a folder.`,
        );
      }
      let next = folder.folders.get(part);
      if (!next) {
        next = { files: new Map(), folders: new Map() };
        folder.folders.set(part, next);
      }
      folder = next;
    }
    const taken =
      base === LAYOUT
        ? folder.layout
        : base === NOT_FOUND && parts.length === 0
          ? notFound
          : folder.files.get(base);
    if (taken) {
      throw new RouteError(`${taken} and ${key} are the same route.`);
    }
    if (base === LAYOUT) {
      folder.layout = key;
    } else if (base === NOT_FOUND) {
      if (parts.length > 0) {
        throw new RouteError(`${key}: +not-found goes directly in app/.`);
      }
      notFound = key;
    } else {
      checkSegment(base, key);
      folder.files.set(base, key);
    }
  }
  return { root, notFound };
}

/**
 * Screens of the navigator at `folder`; `prefix` is the path below it.
 * @returns {RouteNode[]}
 */
function screens(
  /** @type {Folder} */ folder,
  /** @type {string} */ id,
  /** @type {string} */ prefix,
) {
  /** @type {RouteNode[]} */
  const nodes = [];
  for (const [base, file] of folder.files) {
    const name = prefix + base;
    nodes.push({ id: id + base, name, path: pattern(name), file });
  }
  for (const [segment, child] of folder.folders) {
    const name = prefix + segment;
    if (child.layout) {
      nodes.push({
        id: id + segment,
        name,
        path: pattern(`${name}/index`),
        file: child.layout,
        children: order(screens(child, `${id}${segment}/`, "")),
      });
    } else {
      nodes.push(...screens(child, `${id}${segment}/`, `${name}/`));
    }
  }
  return nodes;
}

/** The start screen first: a navigator opens on its first screen. */
function order(/** @type {RouteNode[]} */ nodes) {
  const rank = (/** @type {RouteNode} */ node) =>
    node.name === "index" ? 0 : node.path === "" ? 1 : 2;
  return nodes.sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : 1));
}

/** Two files that answer the same URLs are a mistake. */
function checkPatterns(
  /** @type {RouteNode} */ node,
  /** @type {string} */ base,
  /** @type {Map<string, string>} */ found,
) {
  for (const child of node.children ?? []) {
    const full = [base, child.path].filter(Boolean).join("/");
    if (child.children) {
      checkPatterns(child, full, found);
      continue;
    }
    // Two params in the same place match the same URLs.
    const shape = full.replace(/:[^/]+/g, ":");
    const taken = found.get(shape);
    if (taken) {
      throw new RouteError(
        `${taken} and ${child.file} both answer /${full}. Rename or remove one.`,
      );
    }
    found.set(shape, /** @type {string} */ (child.file));
  }
}

/** @type {typeof import("./tree").buildRoutes} */
function buildRoutes(keys) {
  const { root: folder, notFound } = readFolders(keys);
  const children = order(screens(folder, "", ""));
  if (children.length === 0) {
    throw new RouteError(
      "app/ has no route. Add app/index.tsx with a default export.",
    );
  }
  if (notFound) {
    children.push({
      id: NOT_FOUND,
      name: NOT_FOUND,
      path: "*",
      file: notFound,
    });
  }
  /** @type {RouteNode} */
  const root = { id: "", name: "", path: "", file: folder.layout, children };
  checkPatterns(root, "", new Map());
  return root;
}

/** @type {typeof import("./tree").routeFiles} */
function routeFiles(root) {
  /** @type {[string, string][]} */
  const found = [];
  const visit = (/** @type {RouteNode} */ node) => {
    for (const child of node.children ?? []) {
      if (child.children) visit(child);
      else if (child.id !== NOT_FOUND && child.file)
        found.push([`/${shown(child.id).join("/")}`, child.file]);
    }
  };
  visit(root);
  return new Map(found.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The title of a stack's screen whose name is for the developer only. */
function stackTitle(/** @type {string} */ name) {
  // Without a title, the back button to a group says "Back".
  if (GROUP.test(name)) return { title: "" };
  return name === NOT_FOUND ? { title: "Not found" } : undefined;
}

module.exports = {
  buildRoutes,
  GROUP,
  NOT_FOUND,
  PARAM,
  REST,
  RouteError,
  routeFiles,
  stackTitle,
};
