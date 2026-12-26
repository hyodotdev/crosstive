// `withRouter` for the app's metro.config.js: lets Metro list the files under
// `app/`, writes their paths as types so a wrong `href` does not compile, and
// shows Metro the other packages of a monorepo.

const fs = require("node:fs");
const path = require("node:path");

const { buildRoutes, routeFiles } = require("./tree");

/** Written next to metro.config.js; the app's tsconfig.json includes it. */
const TYPES_FILE = "crosstive-routes.d.ts";

/** Every file under `directory` as `require.context` names it. */
const keysOf = (/** @type {string} */ directory) =>
  fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map(
      (file) => `./${path.relative(directory, file).split(path.sep).join("/")}`,
    );

/** The text of the types file for the route files named by `keys`. */
function routeTypes(/** @type {readonly string[]} */ keys) {
  const root = buildRoutes(keys);
  /** @type {Set<string>} */
  const names = new Set();
  const visit = (/** @type {import("./tree").RouteNode} */ node) => {
    for (const child of node.children ?? []) {
      names.add(child.name);
      visit(child);
    }
  };
  visit(root);
  const table = (/** @type {string[]} */ rows) =>
    rows
      .map((row) => (/^[A-Za-z_]\w*$/.test(row) ? row : JSON.stringify(row)))
      .map((key) => `    ${key}: true;\n`)
      .join("");
  return `// Written by @crosstive/router from the files under app/. Commit it, so the
// paths are checked where Metro does not run. Do not edit it.

import "@crosstive/router";

declare module "@crosstive/router" {
  interface RouteTable {
${table([...routeFiles(root).keys()])}  }

  interface ScreenTable {
${table([...names].sort())}  }
}
`;
}

/** The directory above `app` whose package manager installs it, in a monorepo. */
function workspaceOf(/** @type {string} */ app) {
  for (
    let directory = path.dirname(app);
    directory !== path.dirname(directory);
    directory = path.dirname(directory)
  ) {
    if (fs.existsSync(path.join(directory, "pnpm-workspace.yaml")))
      return directory;
    const manifest = path.join(directory, "package.json");
    if (
      fs.existsSync(manifest) &&
      JSON.parse(fs.readFileSync(manifest, "utf8")).workspaces
    )
      return directory;
  }
}

/** @type {typeof import("./metro").withRouter} */
function withRouter(config, { directory = "app" } = {}) {
  const root = config.projectRoot;
  if (!root) {
    throw new Error(
      "withRouter needs the config of getDefaultConfig(__dirname), which names the app's directory.",
    );
  }
  const routes = path.resolve(root, directory);
  if (!fs.existsSync(routes)) {
    throw new Error(
      `withRouter lists the screens in ${directory}/, and ${root} has no such folder. Make it with a first screen, ${directory}/index.tsx, or name the one you have: withRouter(config, { directory: "src/app" }). An app without the router leaves withRouter out.`,
    );
  }
  const types = path.join(root, TYPES_FILE);
  const write = () => {
    const text = routeTypes(keysOf(routes));
    if (!fs.existsSync(types) || fs.readFileSync(types, "utf8") !== text) {
      fs.writeFileSync(types, text);
    }
  };
  // A mistake in the file names stops Metro here, before it reaches a device.
  write();
  /** @type {NodeJS.Timeout | undefined} */
  let pending;
  fs.watch(routes, { recursive: true }, () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      try {
        write();
      } catch (error) {
        // The app shows the same error; the next save writes the types.
        console.error(error instanceof Error ? error.message : error);
      }
    }, 50);
  })
    .on("error", () => {})
    // The watcher must not keep a finished bundle command running.
    .unref();
  // Metro finds only files it watches, and a monorepo has packages outside the app.
  const workspace = workspaceOf(root);
  return {
    ...config,
    ...(workspace && {
      watchFolders: [...new Set([...(config.watchFolders ?? []), workspace])],
      // pnpm gives a package beside the app none of the libraries it shares.
      resolver: {
        ...config.resolver,
        nodeModulesPaths: [
          ...(config.resolver?.nodeModulesPaths ?? []),
          path.join(root, "node_modules"),
        ],
      },
    }),
    transformer: {
      ...config.transformer,
      // `require.context("./app")` in App.tsx lists the route files.
      unstable_allowRequireContext: true,
    },
  };
}

module.exports = { routeTypes, withRouter };
