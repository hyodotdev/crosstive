import { createContext, useContext, type ComponentType } from "react";

import type { UrlConfig } from "./routes";
import { RouteError, type RouteNode } from "./tree";

/** What `require.context("./app")` returns: the route files, loaded by key. */
export type RouteFiles = {
  (key: string): unknown;
  keys(): string[];
};

/** The app's routes, shared by every navigator and hook. */
export type Routes = {
  files: RouteFiles;
  nodes: ReadonlyMap<string, RouteNode>;
  config: UrlConfig;
};

export const RoutesContext = createContext<Routes | null>(null);

/** The `id` of the navigator the nearest layout file draws. */
export const LayoutContext = createContext<string | null>(null);

/** One page rendered on a server: where it is, and what its screens say. */
export type ServerPage = {
  /** Path and query of the page: `/items/42?tab=a`. */
  readonly url: string;
  /** Set by `<Router>`. */
  routes?: Routes;
  /** Set by the `title` option of the screen in front. */
  title?: string;
  /** Set by a `<Redirect>` on the screen in front. */
  redirect?: string;
};

/** The page being rendered, or `null` in an app that runs on a device. */
export const ServerPageContext = createContext<ServerPage | null>(null);

export function useRoutes(): Routes {
  const routes = useContext(RoutesContext);
  if (!routes) {
    throw new RouteError("This component must be rendered inside <Router>.");
  }
  return routes;
}

/** The default export of the route file at `key`. */
export function routeComponent(files: RouteFiles, key: string): ComponentType {
  const loaded = files(key) as { default?: ComponentType } | undefined;
  if (typeof loaded?.default !== "function") {
    throw new RouteError(
      `app/${key.replace(/^\.\//, "")} has no default export. Export the screen's component as default.`,
    );
  }
  return loaded.default;
}
