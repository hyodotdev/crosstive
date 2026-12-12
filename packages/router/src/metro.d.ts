type MetroConfig = {
  readonly projectRoot?: string;
  readonly transformer?: object;
};

/**
 * Adds the router to the app's Metro config: lets Metro list the route files,
 * and keeps `crosstive-routes.d.ts` listing their paths as types.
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
