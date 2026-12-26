type MetroConfig = {
  readonly projectRoot?: string;
  readonly watchFolders?: readonly string[];
  readonly resolver?: { readonly nodeModulesPaths?: readonly string[] };
  readonly transformer?: object;
};

/**
 * Adds the router to the app's Metro config: lets Metro list the route files,
 * keeps `crosstive-routes.d.ts` listing their paths as types, and in a monorepo
 * lets the app import the packages outside its directory.
 */
export function withRouter<Config extends MetroConfig>(
  config: Config,
  options?: {
    /** The folder `App.tsx` gives the router. Defaults to `app`. */
    directory?: string;
  },
): Config;

/** The text of `crosstive-routes.d.ts` for the route files named by `keys`. */
export function routeTypes(keys: readonly string[]): string;
