/** A screen, or a folder with a `_layout` file, which is a navigator. */
export type RouteNode = {
  /** Unique in the app: the file or folder path without `./` and extension. */
  id: string;
  /** Screen name inside the parent navigator: `index`, `items/[id]`, `(tabs)`. */
  name: string;
  /** URL pattern relative to the parent navigator: ``, `items/:id`, `docs/*`. */
  path: string;
  /** Key of the screen's file. A navigator without a `_layout` file has none. */
  file?: string;
  /** Screens of a navigator, first screen first. A screen has none. */
  children?: RouteNode[];
};

/** A mistake in the files under `app/`, worded for the app developer. */
export class RouteError extends Error {
  override name: "RouteError";
}

/** Name of the screen that answers every URL no other file does. */
export const NOT_FOUND = "+not-found";
/** `(group)`, `[param]`, and `[...rest]`; the first capture is the name. */
export const GROUP: RegExp;
export const PARAM: RegExp;
export const REST: RegExp;

/**
 * The route tree of the files named by `keys`, as `require.context("./app")`
 * lists them: `./index.tsx`, `./(tabs)/_layout.tsx`, `./items/[id].tsx`.
 */
export function buildRoutes(keys: readonly string[]): RouteNode;

/** The file of every path, written as the files write it: `/`, `/items/[id]`. */
export function routeFiles(root: RouteNode): Map<string, string>;

/** The title of a stack's screen whose name is for the developer only. */
export function stackTitle(name: string): { title: string } | undefined;
