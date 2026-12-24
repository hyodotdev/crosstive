import {
  findFocusedRoute,
  NavigationContainerRefContext,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { useContext, useMemo, useSyncExternalStore } from "react";
import { Platform } from "react-native";

import {
  routeAction,
  type CurrentState,
  type Mode,
  type TargetState,
} from "./actions";
import { browser } from "./browser";
import { ServerPageContext, useRoutes } from "./context";
import type {
  ExistingRoute,
  Href,
  PathHint,
  Route,
  RouteParams,
  SearchParams,
  SearchValue,
} from "./href";
import {
  fileInFront,
  hrefPath,
  pathFromState,
  searchParams,
  stateFromPath,
} from "./routes";
import { RouteError } from "./tree";

/** Moves between the app's screens by path. */
export type RouterActions = {
  /** Goes to a screen: back to it when it is open below, else opens it. */
  navigate<const P extends PathHint>(href: ExistingRoute<P>): void;
  /** Opens a screen on top, even when the same screen is in front. */
  push<const P extends PathHint>(href: ExistingRoute<P>): void;
  /** Opens a screen in place of the one in front. */
  replace<const P extends PathHint>(href: ExistingRoute<P>): void;
  /** Closes the screen in front. Does nothing when there is none to return to. */
  back(): void;
  /** Whether `back` has a screen to return to. */
  canGoBack(): boolean;
  /** Changes the params of the screen in front. */
  setParams(params: Record<string, SearchValue>): void;
};

function useContainer() {
  const container = useContext(NavigationContainerRefContext);
  if (!container) {
    throw new RouteError("This hook must be called inside <Router>.");
  }
  return container;
}

/** The actions that move between screens. The object never changes. */
export function useRouter(): RouterActions {
  const container = useContainer();
  const { config } = useRoutes();
  return useMemo(() => {
    const go = (href: Href, mode: Mode): void => {
      const state = container.getRootState() as CurrentState | undefined;
      if (!state) {
        // A redirect on the first screen runs before the navigators are ready.
        const stop = container.addListener("ready", () => {
          stop();
          go(href, mode);
        });
        return;
      }
      const path = hrefPath(href);
      const target = stateFromPath(path, config);
      if (!target) {
        throw new RouteError(
          `No route matches "${path}". Add the file under app/, or app/+not-found.tsx.`,
        );
      }
      container.dispatch(routeAction(state, target as TargetState, mode));
    };
    return {
      navigate: (href) => go(href as Href, "navigate"),
      push: (href) => go(href as Href, "push"),
      replace: (href) => go(href as Href, "replace"),
      back: () => {
        if (container.canGoBack()) container.goBack();
      },
      canGoBack: () => container.canGoBack(),
      setParams: (params) => container.setParams(searchParams(params) as never),
    };
  }, [container, config]);
}

/** The params of `T`: a route of the app, or the type the caller declares. */
type LocalParams<T, Search> = T extends Route ? RouteParams<T> & Search : T;

/**
 * The params of the screen that calls it: the `[name]` parts of its path and
 * the query string. Name the screen's route to have them typed:
 * `useLocalSearchParams<"/items/[id]">()`. A URL holds strings; a `[...name]`
 * part and a repeated query name are arrays of them.
 */
export function useLocalSearchParams<
  T extends Route | object = SearchParams,
  Search extends object = SearchParams,
>(): LocalParams<T, Search> {
  return (useRoute().params ?? {}) as LocalParams<T, Search>;
}

const pathnameOf = (path: string) =>
  `/${(path.split(/[?#]/)[0] ?? "").replace(/^\/+/, "")}`;

/** The path before the first screen is up, which only the web knows. */
const initialPath = () =>
  Platform.OS === "web" ? browser.location.pathname : "/";

type RootState = Parameters<typeof findFocusedRoute>[0];

/** Text read from the screens that are open, or from the URL before there are any. */
function useOpenScreens(
  read: (state: RootState | undefined, url: string) => string,
): string {
  const container = useContainer();
  const page = useContext(ServerPageContext);
  const snapshot = () =>
    read(
      container.isReady() ? container.getRootState() : undefined,
      page?.url ?? initialPath(),
    );
  return useSyncExternalStore(
    (changed) => container.addListener("state", changed),
    snapshot,
    snapshot,
  );
}

/** The path of the screen in front, as the address bar shows it: `/items/42`. */
export function usePathname(): string {
  const { config } = useRoutes();
  return useOpenScreens((state, url) => {
    if (!state) return pathnameOf(url);
    // A route opened by URL keeps it, which is what an unmatched one shows.
    return pathnameOf(
      findFocusedRoute(state)?.path ?? pathFromState(state, config),
    );
  });
}

/**
 * The folders and the file of the screen in front, with groups and params as
 * the files write them: `["(tabs)", "items", "[id]"]`. An `index` file adds
 * nothing, so the first screen of a plain app has none.
 */
export function useSegments(): string[] {
  const { config } = useRoutes();
  const file = useOpenScreens((state, url) =>
    fileInFront(state ?? stateFromPath(url, config)),
  );
  return useMemo(() => file.split("/").filter(Boolean), [file]);
}

export { useNavigation };
