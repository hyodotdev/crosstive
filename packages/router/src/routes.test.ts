import { describe, expect, test } from "bun:test";

import { routeAction, type CurrentState, type TargetState } from "./actions";
import {
  fileInFront,
  hrefPath,
  pathFromState,
  routeUrl,
  stateFromPath,
  urlConfig,
} from "./routes";
import { buildRoutes, routeFiles, stackTitle, type RouteNode } from "./tree";

const APP = [
  "./_layout.tsx",
  "./(tabs)/_layout.tsx",
  "./(tabs)/index.tsx",
  "./(tabs)/settings.tsx",
  "./items/[id].tsx",
  "./items/index.tsx",
  "./docs/[...path].tsx",
  "./about.tsx",
  "./+not-found.tsx",
  "./components.d.ts",
  "./about.test.tsx",
  "./items/[id].test.tsx",
  "./docs/[...path].web.tsx",
  "./notes.md",
];

const names = (node: RouteNode) => node.children?.map((child) => child.name);
const state = (path: string, keys = APP) =>
  stateFromPath(path, urlConfig(buildRoutes(keys)));

test.each([
  ["/", "(tabs)"],
  ["/settings", "(tabs)/settings"],
  ["/items", "items"],
  ["/items/42?tab=a", "items/[id]"],
  ["/docs/a/b", "docs/[...path]"],
  ["/nowhere", "+not-found"],
])("the file in front at %s is %s", (path, file) => {
  expect(fileInFront(state(path))).toBe(file);
});

describe("buildRoutes", () => {
  test("a folder with a layout is a navigator; one without adds to its parent", () => {
    const root = buildRoutes(APP);
    expect(root.file).toBe("./_layout.tsx");
    expect(names(root)).toEqual([
      "(tabs)",
      "about",
      "docs/[...path]",
      "items/[id]",
      "items/index",
      "+not-found",
    ]);
    const tabs = root.children?.[0] as RouteNode;
    expect(tabs.file).toBe("./(tabs)/_layout.tsx");
    expect(names(tabs)).toEqual(["index", "settings"]);
  });

  test("the start screen is first and an app needs no root layout", () => {
    const root = buildRoutes(["./zebra.tsx", "./index.tsx", "./apple.tsx"]);
    expect(root.file).toBeUndefined();
    expect(names(root)).toEqual(["index", "apple", "zebra"]);
  });

  test("paths drop groups and index, and name params", () => {
    const root = buildRoutes(APP);
    const paths = Object.fromEntries(
      (root.children ?? []).map((child) => [child.name, child.path]),
    );
    expect(paths).toEqual({
      "(tabs)": "",
      about: "about",
      "docs/[...path]": "docs/*",
      "items/[id]": "items/:id",
      "items/index": "items",
      "+not-found": "*",
    });
  });

  test.each([
    [["./notes.md"], "app/ has no route"],
    [["./index.tsx", "./index.js"], "are the same route"],
    [["./index.tsx", "./(a)/index.tsx"], "both answer /"],
    [["./a/[id].tsx", "./a/[slug].tsx"], "both answer /a/:slug"],
    [["./[...rest]/a.tsx"], "is a file, not a folder"],
    [["./a/[...x].tsx", "./(b)/a/[...y].tsx"], "both answer /a/*"],
    [["./[...rest].tsx", "./+not-found.tsx"], "both answer /*"],
    [["./index.tsx", "./[a-b].tsx"], "is not a route name"],
    [["./index.tsx", "./a/+not-found.tsx"], "goes directly in app/"],
    [["./index.tsx", "./a:b.tsx"], "is not a route name"],
  ])("%j is refused", (keys, message) => {
    expect(() => buildRoutes(keys)).toThrow(message);
  });
});

describe("routeFiles", () => {
  test("lists each path once, as its files write it", () => {
    expect([...routeFiles(buildRoutes(APP)).keys()]).toEqual([
      "/",
      "/about",
      "/docs/[...path]",
      "/items",
      "/items/[id]",
      "/settings",
    ]);
  });
});

describe("URLs", () => {
  test("a URL opens the screen its file path names", () => {
    expect(state("/")?.routes).toEqual([
      { name: "(tabs)", state: { routes: [{ name: "index", path: "" }] } },
    ]);
    expect(state("/settings")?.routes[0]?.state).toEqual({
      index: 1,
      routes: [{ name: "index" }, { name: "settings", path: "/settings" }],
    });
  });

  test("a deeper screen opens above the start screen with its params", () => {
    expect(state("/items/42?tab=reviews")?.routes).toEqual([
      { name: "(tabs)" },
      {
        name: "items/[id]",
        params: { id: "42", tab: "reviews" },
        path: "/items/42?tab=reviews",
      },
    ]);
  });

  test("an unknown URL opens +not-found, or nothing without one", () => {
    expect(state("/nowhere/at/all")?.routes.at(-1)?.name).toBe("+not-found");
    expect(state("/nowhere", ["./index.tsx"])).toBeUndefined();
  });

  test("a state maps back to the URL that opens it", () => {
    const config = urlConfig(buildRoutes(APP));
    for (const path of [
      "/",
      "/settings",
      "/items",
      "/items/42",
      "/about",
      "/docs/a",
      "/docs/a/b/c?tab=x&tab=y",
      "/docs/100%25%20%21s/a%2Fb",
    ]) {
      expect(pathFromState(stateFromPath(path, config)!, config)).toBe(path);
    }
  });

  test("a catch-all screen gets the rest of the URL as segments", () => {
    const focused = (path: string, keys?: string[]) =>
      state(path, keys)?.routes.at(-1);
    expect(focused("/docs/guide/a%20b?tab=x")).toMatchObject({
      name: "docs/[...path]",
      params: { path: ["guide", "a b"], tab: "x" },
    });
    expect(focused("/docs/a%2Fb/c")?.params).toEqual({ path: ["a/b", "c"] });
    // The folder itself is another file's URL, and here no file answers it.
    expect(focused("/docs")?.name).toBe("+not-found");
    expect(
      focused("/eve/files/a/b", [
        "./index.tsx",
        "./[user]/_layout.tsx",
        "./[user]/files/[...path].tsx",
        "./[user]/files/new.tsx",
      ]),
    ).toMatchObject({
      name: "[user]",
      params: { user: "eve" },
      state: {
        routes: [{ name: "files/[...path]", params: { path: ["a", "b"] } }],
      },
    });
  });

  test("a file with a longer name wins over a catch-all", () => {
    const keys = ["./[...rest].tsx", "./docs/[...path].tsx", "./docs/new.tsx"];
    const name = (path: string) => state(path, keys)?.routes.at(-1)?.name;
    expect(name("/docs/new")).toBe("docs/new");
    expect(name("/docs/other")).toBe("docs/[...path]");
    expect(name("/else/where")).toBe("[...rest]");
  });
});

describe("routeUrl", () => {
  test.each([
    ["myapp://items/42", "crosstive-route:///items/42"],
    ["myapp:///items/42?tab=a", "crosstive-route:///items/42?tab=a"],
    ["myapp://", "crosstive-route:///"],
    ["https://example.com/items/42#top", "crosstive-route:///items/42#top"],
    ["https://example.com", "crosstive-route:///"],
    ["com.example.app://settings", "crosstive-route:///settings"],
  ])("%s is %s", (url, expected) => {
    expect(routeUrl(url)).toBe(expected);
  });
});

describe("hrefPath", () => {
  test("params fill the path and the rest is the query", () => {
    expect(hrefPath("/items/42?tab=a")).toBe("/items/42?tab=a");
    expect(
      hrefPath({ pathname: "/items/[id]", params: { id: "a b", page: 2 } }),
    ).toBe("/items/a%20b?page=2");
    expect(hrefPath({ pathname: "/(tabs)/settings" })).toBe("/settings");
    expect(hrefPath({ pathname: "/(tabs)" })).toBe("/");
    expect(
      hrefPath({
        pathname: "/docs/[...path]",
        params: { path: ["a b", 2, "c/d"], tag: ["x", "y"], page: undefined },
      }),
    ).toBe("/docs/a%20b/2/c%2Fd?tag=x&tag=y");
  });

  test("a missing param or a relative path is refused", () => {
    expect(() => hrefPath({ pathname: "/items/[id]" })).toThrow(
      'needs the param "id"',
    );
    expect(() =>
      hrefPath({ pathname: "/docs/[...path]", params: { path: [] } }),
    ).toThrow('needs the param "path"');
    expect(() => hrefPath("items/42")).toThrow('starts with "/"');
  });
});

describe("routeAction", () => {
  const tabs: CurrentState = {
    key: "tab-1",
    type: "tab",
    index: 0,
    routes: [{ name: "index" }, { name: "settings" }],
  };
  const current: CurrentState = {
    key: "stack-1",
    type: "stack",
    index: 0,
    routes: [{ name: "(tabs)", state: tabs }],
  };
  const target = (path: string) => state(path) as TargetState;

  test("a screen of the root stack is pushed there", () => {
    expect(routeAction(current, target("/items/42"), "push")).toEqual({
      type: "PUSH",
      payload: {
        name: "items/[id]",
        params: { id: "42" },
        path: "/items/42",
      },
      target: "stack-1",
    });
    expect(routeAction(current, target("/about"), "replace").type).toBe(
      "REPLACE",
    );
    expect(routeAction(current, target("/about"), "navigate")).toEqual({
      type: "NAVIGATE",
      payload: { name: "about", path: "/about", pop: true },
      target: "stack-1",
    });
  });

  test("an unmatched URL opens +not-found and keeps the URL", () => {
    expect(routeAction(current, target("/no/where"), "push")).toEqual({
      type: "NAVIGATE",
      payload: { name: "+not-found", path: "/no/where" },
      target: "stack-1",
    });
  });

  test("a tab is switched to inside the tabs it belongs to", () => {
    expect(routeAction(current, target("/settings"), "push")).toEqual({
      type: "NAVIGATE",
      payload: { name: "settings", path: "/settings", pop: true },
      target: "tab-1",
    });
  });

  test("a navigator that is not open yet gets the screen as params", () => {
    const away: CurrentState = {
      ...current,
      routes: [{ name: "about" }],
    };
    expect(routeAction(away, target("/settings?x=1"), "push")).toEqual({
      type: "PUSH",
      payload: {
        name: "(tabs)",
        params: {
          screen: "settings",
          params: { x: "1" },
          path: "/settings?x=1",
        },
      },
      target: "stack-1",
    });
  });
});

test("a header never shows a name that is for the developer", () => {
  expect(stackTitle("(tabs)")).toEqual({ title: "" });
  expect(stackTitle("+not-found")).toEqual({ title: "Not found" });
  expect(stackTitle("about")).toBeUndefined();
});
