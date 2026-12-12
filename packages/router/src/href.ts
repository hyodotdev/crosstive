// The types that check a path against the app's own files. `withRouter` in
// the app's Metro config lists the files in `crosstive-routes.d.ts`.

import type { RouteTable, ScreenTable } from "./index";

type Listed = keyof RouteTable & string;

/** A path as its file writes it: `/items/[id]`. Any string until Metro has listed the files. */
export type Route = [Listed] extends [never] ? string : Listed;

/** The name a layout gives a screen: `index`, `items/[id]`, `(tabs)`. */
export type ScreenName = [keyof ScreenTable] extends [never]
  ? string
  : keyof ScreenTable & string;

/** A value a param or the query string is written from. */
export type SearchValue =
  | string
  | number
  | boolean
  | undefined
  | readonly (string | number | boolean)[];

/** What the query string holds: a repeated name gives every value. */
export type SearchParams = Record<string, string | string[] | undefined>;

type Flat<T> = { [K in keyof T]: T[K] };

/** The `[name]` parts of a path, each read as `One` and `[...name]` as `Many`. */
type Named<
  R extends string,
  One,
  Many,
> = R extends `${infer Head}/${infer Tail}`
  ? Named<Head, One, Many> & Named<Tail, One, Many>
  : R extends `[...${infer Name}]`
    ? { [K in Name]: Many }
    : R extends `[${infer Name}]`
      ? { [K in Name]: One }
      : unknown;

/** The params in the path of a route: `/items/[id]` has `{ id: string }`. */
export type RouteParams<R extends Route> = string extends R
  ? SearchParams
  : unknown extends Named<R, string, string[]>
    ? {}
    : Flat<Named<R, string, string[]>>;

/**
 * The type of `generateStaticParams` in the file of route `R`: the params of
 * each page a static web build renders.
 */
export type GenerateStaticParams<R extends Route> = () =>
  readonly RouteParams<R>[] | Promise<readonly RouteParams<R>[]>;

type Query = Record<string, SearchValue>;

/** A route and the values of its params; the ones it does not name are the query. */
type RouteHref<R extends Route> = string extends R
  ? { pathname: string; params?: Query }
  : unknown extends Named<R, string, string[]>
    ? { pathname: R; params?: Query }
    : {
        pathname: R;
        params: Named<R, string | number, readonly (string | number)[]> & Query;
      };

export type HrefObject = { [R in Route]: RouteHref<R> }[Route];

type StaticRoute<R extends string = Route> = R extends `${string}[${string}`
  ? never
  : R;

/** A route with its params open: `/items/[id]` → `/items/${string}`. */
type Open<R extends string> = R extends `${infer Head}[${string}]${infer Tail}`
  ? `${Head}${string}${Open<Tail>}`
  : R;

/** A path of the app, or a route with its params. */
export type Href =
  | (string extends Route
      ? string
      : Open<Route> | `${StaticRoute}${"?" | "#"}${string}`)
  | HrefObject;

type WithoutQuery<P extends string> =
  P extends `${infer Path}${"?" | "#"}${string}` ? WithoutQuery<Path> : P;

type SegmentMatches<
  P extends string,
  R extends string,
> = R extends `[${string}]`
  ? P extends ""
    ? false
    : true
  : P extends R
    ? true
    : false;

type Matches<P extends string, R extends string> = R extends `[...${string}]`
  ? P extends ""
    ? false
    : true
  : R extends `${infer RouteHead}/${infer RouteTail}`
    ? P extends `${infer Head}/${infer Tail}`
      ? SegmentMatches<Head, RouteHead> extends true
        ? Matches<Tail, RouteTail>
        : false
      : false
    : P extends `${string}/${string}`
      ? false
      : SegmentMatches<P, R>;

type AnyMatch<P extends string, R extends string = Route> = R extends string
  ? Matches<P, R>
  : never;

/** `P` when a file answers it, else a type no path has. */
type Checked<P extends string> = string extends Route
  ? P
  : P extends string
    ? true extends AnyMatch<WithoutQuery<P>>
      ? P
      : { readonly noFile: P }
    : never;

/** What an editor offers inside the quotes. */
export type PathHint = StaticRoute | (string & {});

/**
 * An `href` argument: a path checked segment by segment, or a `HrefObject`. An
 * editor says a wrong one "is not assignable to ExistingRoute".
 */
export type ExistingRoute<P extends PathHint> = (P & Checked<P>) | HrefObject;
