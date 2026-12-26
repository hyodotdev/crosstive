import {
  NavigationContainer,
  type LinkingOptions,
  type Theme,
} from "@react-navigation/native";
import { useContext, useMemo, type ReactElement } from "react";
import { Linking } from "react-native";

import { appLinks } from "./appLinks";
import { browser } from "./browser";
import { ClockColor } from "./ClockColor";
import {
  RoutesContext,
  ServerPageContext,
  type RouteFiles,
  type Routes,
} from "./context";
import { RootLayout } from "./navigators";
import {
  indexRoutes,
  LINK_PREFIX,
  pathFromState,
  stateFromPath,
  urlConfig,
} from "./routes";
import { buildRoutes } from "./tree";

type RouterProps = {
  /** The route files: `require.context("./app")`. */
  routes: RouteFiles;
  /**
   * Colors and fonts of the navigators, and on iOS the color of the clock:
   * light for a dark theme. Defaults to React Navigation's.
   */
  theme?: Theme;
};

// Every URL the system opens the app with is one of the app's own, so the
// router accepts any scheme and host; `crosstive.json` decides which arrive.
const links = appLinks(Linking);

/** On the web, a screen without a `title` is titled after the app. */
const documentTitle = {
  formatter: (options?: { title?: string }) =>
    options?.title ??
    browser.document.querySelector('meta[name="application-name"]')?.content ??
    browser.document.title,
};

/**
 * The app's navigation: every file under `app/` is a screen at the URL of
 * its path, and every `_layout` file is the navigator of its folder.
 */
export function Router({ routes: files, theme }: RouterProps): ReactElement {
  const routes = useMemo<Routes>(() => {
    const root = buildRoutes(files.keys());
    return { files, nodes: indexRoutes(root), config: urlConfig(root) };
  }, [files]);
  const linking = useMemo(
    () =>
      ({
        prefixes: [LINK_PREFIX],
        getInitialURL: links.getInitialURL,
        subscribe: links.subscribe,
        config: routes.config.read,
        getStateFromPath: (path) => stateFromPath(path, routes.config),
        getPathFromState: (state) => pathFromState(state, routes.config),
      }) as LinkingOptions<object>,
    [routes],
  );
  const page = useContext(ServerPageContext);
  if (page) page.routes = routes;
  return (
    <RoutesContext.Provider value={routes}>
      <NavigationContainer
        linking={linking}
        theme={theme}
        documentTitle={documentTitle}
        onReady={links.ready}
      >
        <ClockColor dark={theme?.dark}>
          <RootLayout />
        </ClockColor>
      </NavigationContainer>
    </RoutesContext.Provider>
  );
}
