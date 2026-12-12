# 0020: A file-based router on React Navigation

## Status

Accepted on 2026-12-18. Hyo asked for the routing experience of Expo Router
in Crosstive, which reverses the fixed decision that Crosstive builds no
router, and approved the design the same day. It adds a published package,
its API, and what a new app contains.

## Context

A new app was one screen in `App.tsx`. Adding a second screen meant choosing
and installing a navigation library, writing a navigator, a param list type,
and a linking table that repeats every screen's path. The three lists drift:
a screen added to the navigator and not to the linking table opens from the
app and not from a URL.

Expo Router removes that work by reading the screens from the file tree. It
depends on Expo's packages and its Metro setup, so a Crosstive app cannot
install it.

React Navigation already has the navigators, the native stack, the URL
matching, and the browser history. What is missing is small: the code that
turns a file tree into navigators and a linking table.

## Decision

1. **`@crosstive/router` is a JavaScript package** in `packages/router`,
   released at the one version. It has no native code and no module spec. It
   depends on `@react-navigation/native`, `native-stack`, and `bottom-tabs`;
   the app installs `react-native-screens` and
   `react-native-safe-area-context`, which React Native links.
2. **Files under `app/` are the routes.** `app/index.tsx` is `/`,
   `app/items/[id].tsx` is `/items/:id`, a folder in parentheses adds nothing
   to the URL, and `app/+not-found.tsx` answers every other URL. A folder
   with a `_layout.tsx` is a navigator; one without adds its screens to the
   navigator above. An app with no `app/_layout.tsx` gets a stack.
3. **The app names the folder itself.** `App.tsx` renders
   `<Router routes={require.context("./app")} />`. Metro lists the files, so
   a new file is a screen on the next Fast Refresh and no command generates
   a route list. The template's `metro.config.js` turns on
   `unstable_allowRequireContext`, the same Metro option Expo Router uses.
4. **The API is the part of Expo Router that apps use every day:** `Router`,
   `Stack`, `Tabs`, `Stack.Screen` and `Tabs.Screen`, `Link`, `Redirect`,
   `useRouter` (`navigate`, `push`, `replace`, `back`, `canGoBack`,
   `setParams`), `useLocalSearchParams`, `usePathname`, and React
   Navigation's `useNavigation` and `useFocusEffect`.
5. **Every URL the system opens the app with is routed.** The router accepts
   any scheme and host, because only the schemes and domains in
   `crosstive.json` reach the app. No prefix list is repeated in JavaScript.
6. **A mistake in the files is an error that names the file**: two files for
   one URL, a route file with no default export, a `Stack.Screen` whose name
   matches no file, a path no file answers.
7. **`crosstive create` writes an app that uses it**: `App.tsx`,
   `app/_layout.tsx`, and `app/index.tsx`.
8. **An app may leave it out.** React Navigation used directly, or any other
   router, works as before; removing the router is deleting `app/` and the
   dependency.

## Evidence

- `bun test` in `packages/router` covers the route tree, the linking table
  against React Navigation's own `getStateFromPath` and `getPathFromState`,
  the URL rewrite, and the choice of action.
- An app created from packed tarballs, with tabs in a group, a dynamic
  route, and `+not-found`, was driven on an iPhone simulator, built with
  SwiftPM: tab switch, `Link`, `push` with params and a query, `replace`,
  `back`, `navigate` back to a tab from a pushed screen, a cold start from
  `routertrial://items/55?tab=deep` with the tabs below it, a link to the
  running app, an unknown URL on the not-found screen, a `Redirect`, and a
  route file added while the app ran, which became a screen without a
  restart.
- The same app passed the same steps on an Android phone, with the hardware
  back button, and in a browser from `npx serve --single web`: a direct load
  of `/items/42?tab=web`, the address bar after each move, the browser's
  back button, and `Link` as an `<a>`.
- An app straight from `crosstive create`, with nothing edited, passed its
  type check, bundled for the web, and showed its start screen on the iPhone
  simulator.

## Consequences

- The fixed decision becomes "no renderer, dev client, or cloud service";
  the router is one package on React Navigation, not a new navigation
  runtime.
- Crosstive follows React Navigation's major versions. A new major is a
  router release.
- `unstable_allowRequireContext` is a Metro option with `unstable` in its
  name. Expo Router has shipped on it for years; if Metro renames it, the
  template and the guide change in one release.
- Left out on purpose until asked for: typed `href` values checked against
  the files, catch-all routes, a drawer, relative paths, `asChild` on
  `Link`, and server rendering. Each can be added without changing what is
  here. [ADR 0024](0024-typed-routes-and-rendered-pages.md) adds all but
  relative paths.
- A new app installs React Navigation and `react-native-screens` even when
  it has one screen.

## Alternatives

- **Keep "no router" and document React Navigation.** No new contract, and
  the three lists stay the app's to keep in step. Rejected by Hyo.
- **Generate a route file with a CLI command.** It needs a watcher to see a
  new file, or the developer runs a command and forgets. `require.context`
  has neither problem.
- **Wrap Expo Router.** It imports `expo`, `expo-constants`, and
  `expo-linking`, which is the dependency Crosstive exists to avoid.
- **A subpath of `crosstive`.** The runtime would then depend on React
  Navigation in every app, including one that does not route.
