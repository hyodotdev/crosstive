// Maps URLs to the screens of the route tree and back.

import { getPathFromState, getStateFromPath } from "@react-navigation/core";

import type { Href, SearchValue } from "./href";
import { GROUP, PARAM, REST, RouteError, type RouteNode } from "./tree";

type ScreenConfig = {
  path: string;
  stringify?: Record<string, (value: unknown) => string>;
} & Partial<LinkingConfig>;

/** React Navigation's linking config for one navigator. */
export type LinkingConfig = {
  initialRouteName?: string;
  screens: Record<string, string | ScreenConfig>;
};

/** How React Navigation reads and writes the app's URLs. */
export type UrlConfig = { read: LinkingConfig; write: LinkingConfig };

/** The last param of a catch-all screen's name: `docs/[...path]` → `path`. */
const restOf = (name: string) =>
  REST.exec(name.slice(name.lastIndexOf("/") + 1))?.[1];

// React Navigation has no param that spans segments. A URL is read with `*`,
// and the param is added after; it is written as one segment behind a mark,
// with `!s` for a slash and `!p` for a percent sign, and unpacked after.
const REST_MARK = "!rest!";

const packRest = (value: unknown) =>
  REST_MARK +
  (Array.isArray(value) ? value : [value])
    .map((part) =>
      encodeURIComponent(String(part))
        .replaceAll("!", "%21")
        .replaceAll("%", "!p"),
    )
    .join("!s");

function unpackRest(path: string): string {
  const start = path.indexOf(REST_MARK);
  if (start === -1) return path;
  const query = path.indexOf("?", start);
  const end = query === -1 ? path.length : query;
  const rest = path
    .slice(start + REST_MARK.length, end)
    .replaceAll("!s", "/")
    .replaceAll("!p", "%");
  return path.slice(0, start) + rest + path.slice(end);
}

function linking(node: RouteNode, write: boolean): LinkingConfig {
  const children = node.children ?? [];
  const first = children[0];
  const config: LinkingConfig = { screens: {} };
  // A link to a deeper screen opens it above the start screen.
  if (first && first.path === "") {
    config.initialRouteName = first.name;
  }
  for (const child of children) {
    const rest = restOf(child.name);
    config.screens[child.name] = child.children
      ? { path: child.path, ...linking(child, write) }
      : write && rest
        ? {
            path: child.path.replace(/\*$/, `:${rest}`),
            stringify: { [rest]: packRest },
          }
        : child.path;
  }
  return config;
}

/** The linking configs that map URLs to the screens of `node`. */
export const urlConfig = (node: RouteNode): UrlConfig => ({
  read: linking(node, false),
  write: linking(node, true),
});

type State = NonNullable<ReturnType<typeof getStateFromPath>>;

/** The navigation state that shows `path`, or `undefined` when no file does. */
export function stateFromPath(
  path: string,
  { read }: UrlConfig,
): State | undefined {
  const state = getStateFromPath(path, read as never);
  let level: State | undefined = state;
  let screens: LinkingConfig["screens"] | undefined = read.screens;
  let depth = 0;
  while (level) {
    const route = level.routes[level.index ?? level.routes.length - 1];
    const config: string | ScreenConfig | undefined =
      screens?.[route?.name ?? ""];
    if (!route || config === undefined) break;
    const pattern = typeof config === "string" ? config : config.path;
    depth += pattern.split("/").filter(Boolean).length;
    const rest = route.state ? undefined : restOf(route.name);
    if (rest) {
      const segments = (path.split(/[?#]/)[0] as string)
        .split("/")
        .filter(Boolean)
        .slice(depth - 1)
        .map(decodeURIComponent);
      Object.assign(route, { params: { ...route.params, [rest]: segments } });
    }
    screens = typeof config === "string" ? undefined : config.screens;
    level = route.state as State | undefined;
  }
  return state;
}

/** The URL path that shows `state`. */
export const pathFromState = (
  state: Parameters<typeof getPathFromState>[0],
  { write }: UrlConfig,
): string => unpackRest(getPathFromState(state, write as never));

type NamedState = {
  index?: number;
  routes: readonly { name: string; state?: unknown }[];
};

/** The file that shows the screen in front of `state`, by its folders: `(tabs)/items/[id]`. */
export function fileInFront(state: NamedState | undefined): string {
  const names: string[] = [];
  let level = state;
  while (level) {
    const route = level.routes[level.index ?? level.routes.length - 1];
    if (!route) break;
    names.push(route.name);
    level = route.state as NamedState | undefined;
  }
  return names.join("/").replace(/(^|\/)index$/, "");
}

/** Every node of the tree by its `id`. */
export function indexRoutes(
  node: RouteNode,
  found = new Map<string, RouteNode>(),
): Map<string, RouteNode> {
  found.set(node.id, node);
  for (const child of node.children ?? []) indexRoutes(child, found);
  return found;
}

/** The prefix the router hands React Navigation every incoming URL under. */
export const LINK_PREFIX = "crosstive-route://";

/**
 * Rewrites a URL the system opened the app with to `LINK_PREFIX` and the
 * route path: `myapp://items/42` and `https://example.com/items/42` are both
 * `/items/42`. The app received the URL, so its scheme and host are its own.
 */
export function routeUrl(url: string): string {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^?#]*)(.*)$/.exec(url);
  if (!match) return url;
  const [, scheme, location, rest] = match as unknown as [
    string,
    string,
    string,
    string,
  ];
  const web = /^https?$/i.test(scheme);
  const path = web ? location.replace(/^[^/]*/, "") : location;
  return `${LINK_PREFIX}/${path.replace(/^\/+/, "")}${rest}`;
}

/** The params a screen reads for `values`: strings, as a URL would give. */
export function searchParams(
  values: Record<string, SearchValue>,
): Record<string, string | string[] | undefined> {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      Array.isArray(value)
        ? value.map(String)
        : value === undefined
          ? undefined
          : String(value),
    ]),
  );
}

/**
 * The URL path of `href`. Params named in the pathname as `[name]` fill it;
 * the others become the query string.
 */
export function hrefPath(href: Href): string {
  const pathname = typeof href === "string" ? href : href.pathname;
  if (!pathname.startsWith("/")) {
    throw new RouteError(
      `"${pathname}" is not a route path. A path starts with "/".`,
    );
  }
  if (typeof href === "string") return href;
  const rest = new Map(Object.entries(searchParams(href.params ?? {})));
  const take = (name: string) => {
    const value = rest.get(name);
    rest.delete(name);
    if (value === undefined || value.length === 0) {
      throw new RouteError(`"${pathname}" needs the param "${name}".`);
    }
    return value;
  };
  const path = pathname
    .split("/")
    .filter((part) => !GROUP.test(part))
    .map((part) => {
      const name = (REST.exec(part) ?? PARAM.exec(part))?.[1];
      if (!name) return part;
      return [take(name)].flat().map(encodeURIComponent).join("/");
    })
    .join("/");
  const query = [...rest]
    .flatMap(([name, value]) =>
      [value ?? []]
        .flat()
        .map(
          (item) => `${encodeURIComponent(name)}=${encodeURIComponent(item)}`,
        ),
    )
    .join("&");
  return (path || "/") + (query ? `?${query}` : "");
}
