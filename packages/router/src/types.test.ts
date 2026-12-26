import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";

import { routeTypes, withRouter } from "./metro";

const ROOT = path.join(import.meta.dir, "../type-tests");
const ROUTES = [
  "./_layout.tsx",
  "./(tabs)/_layout.tsx",
  "./(tabs)/index.tsx",
  "./(tabs)/settings.tsx",
  "./about.tsx",
  "./items/[id].tsx",
  "./items/[id]/edit.tsx",
  "./docs/[...path].tsx",
  "./+not-found.tsx",
];
const USE = path.join(ROOT, "hrefs.tsx");

/** The language service an editor uses, on `type-tests/` with extra files. */
function service(extra: Record<string, string> = {}) {
  const { config } = ts.readConfigFile(
    path.join(ROOT, "tsconfig.json"),
    ts.sys.readFile,
  );
  const { options, fileNames } = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    ROOT,
  );
  const read = (file: string) => extra[file] ?? ts.sys.readFile(file);
  return ts.createLanguageService({
    getCompilationSettings: () => options,
    getScriptFileNames: () => [
      ...new Set([...fileNames, ...Object.keys(extra)]),
    ],
    getScriptVersion: () => "1",
    getScriptSnapshot: (file) => {
      const text = read(file);
      return text === undefined
        ? undefined
        : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => ROOT,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: (file) => file in extra || ts.sys.fileExists(file),
    readFile: read,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  });
}

const messages = (found: readonly ts.Diagnostic[]) =>
  found.map((one) => ts.flattenDiagnosticMessageText(one.messageText, "\n"));

test("the fixture's routes are what Metro's config writes", () => {
  expect(routeTypes(ROUTES)).toBe(
    fs.readFileSync(path.join(ROOT, "crosstive-routes.d.ts"), "utf8"),
  );
});

test("a right path compiles and a wrong one does not", () => {
  expect(messages(service().getSemanticDiagnostics(USE))).toEqual([]);
}, 60_000);

test("a wrong path is named, and the right ones are offered while typing", () => {
  const file = path.join(ROOT, "typing.tsx");
  const text = `import { Link } from "@crosstive/router";
export const Typing = () => <Link href="/abuot">About</Link>;
`;
  const editor = service({ [file]: text });
  expect(messages(editor.getSemanticDiagnostics(file)).join()).toContain(
    `'"/abuot"' is not assignable to type 'ExistingRoute<`,
  );
  const offered = editor
    .getCompletionsAtPosition(file, text.indexOf("/abuot") + 1, undefined)
    ?.entries.map((entry) => entry.name);
  expect(offered?.sort()).toEqual(["/", "/about", "/settings"]);
}, 60_000);

test("before Metro lists the files, any path compiles", () => {
  const table = path.join(ROOT, "crosstive-routes.d.ts");
  const file = path.join(ROOT, "before.tsx");
  const editor = service({
    [table]: "export {};",
    [file]: `import { Link, Stack, useLocalSearchParams, useRouter } from "@crosstive/router";
export function Before({ path }: { path: string }) {
  const { id } = useLocalSearchParams<"/items/[id]">();
  useRouter().push(path);
  useRouter().push({ pathname: "/items/[id]", params: { id: 1 } });
  return <><Stack.Screen name="any" /><Link href="/any">{id}</Link></>;
}
`,
  });
  expect(messages(editor.getSemanticDiagnostics(file))).toEqual([]);
}, 60_000);

// Runs under Node, as Metro does.
const WATCH = `
const fs = require("node:fs");
const { withRouter } = require("./src/metro.js");
const app = process.argv[1];
const config = withRouter({ projectRoot: app, transformer: { minifierPath: "kept" } });
const read = () => fs.readFileSync(app + "/crosstive-routes.d.ts", "utf8");
const first = read();
fs.writeFileSync(app + "/app/items/[id].tsx", "");
const started = Date.now();
const timer = setInterval(() => {
  if (read() === first && Date.now() - started < 10000) return;
  clearInterval(timer);
  console.log(JSON.stringify({ config, first, second: read() }));
}, 20);
`;

test("withRouter writes the types, follows new files, and lets Metro exit", () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-router-"));
  try {
    fs.mkdirSync(path.join(app, "app/items"), { recursive: true });
    expect(() => withRouter({ projectRoot: app })).toThrow("app/ has no route");
    fs.writeFileSync(path.join(app, "app/index.tsx"), "");
    const run = Bun.spawnSync(["node", "-e", WATCH, app], {
      cwd: path.join(import.meta.dir, ".."),
      timeout: 15_000,
    });
    expect(run.exitCode).toBe(0);
    const { config, first, second } = JSON.parse(run.stdout.toString());
    expect(config.transformer).toEqual({
      minifierPath: "kept",
      unstable_allowRequireContext: true,
    });
    expect(first).toBe(routeTypes(["./index.tsx"]));
    expect(second).toBe(routeTypes(["./index.tsx", "./items/[id].tsx"]));
  } finally {
    fs.rmSync(app, { recursive: true });
  }
}, 20_000);

test("withRouter says what to do about a missing folder", () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), "router-"));
  try {
    expect(() => withRouter({ projectRoot: app })).toThrow(
      "Make it with a first screen, app/index.tsx",
    );
    expect(() =>
      withRouter({ projectRoot: app }, { directory: "src/screens" }),
    ).toThrow("lists the screens in src/screens/");
  } finally {
    fs.rmSync(app, { recursive: true });
  }
});

test("withRouter shows Metro the packages of a monorepo", () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-router-"));
  try {
    const app = path.join(workspace, "apps/mobile");
    fs.mkdirSync(path.join(app, "app"), { recursive: true });
    fs.writeFileSync(path.join(app, "app/index.tsx"), "");
    fs.writeFileSync(path.join(app, "package.json"), "{}");
    const config = { projectRoot: app, watchFolders: ["/shared"] };
    expect(withRouter(config)).toMatchObject({ watchFolders: ["/shared"] });
    expect(withRouter(config)).not.toHaveProperty("resolver");

    const manifest = path.join(workspace, "package.json");
    fs.writeFileSync(manifest, '{ "workspaces": ["apps/*"] }');
    expect(withRouter(config).watchFolders).toEqual(["/shared", workspace]);

    fs.writeFileSync(manifest, "{}");
    fs.writeFileSync(path.join(workspace, "pnpm-workspace.yaml"), "");
    expect(withRouter(config).watchFolders).toEqual(["/shared", workspace]);
    // A package beside the app finds the libraries of the app.
    expect(withRouter(config)).toMatchObject({
      resolver: { nodeModulesPaths: [path.join(app, "node_modules")] },
    });
  } finally {
    fs.rmSync(workspace, { recursive: true });
  }
});
