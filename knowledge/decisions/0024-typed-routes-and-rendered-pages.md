# 0024: Typed routes, a drawer, and pages rendered to HTML

## Status

Accepted on 2026-12-20. Hyo decided that the features
[ADR 0020](0020-file-based-router.md) left out are required, with complete
types: checked `href` values, catch-all routes, a drawer, `asChild`, and server
rendering, and approved the design the same day.

## Context

With 0020 an `href` was any string. A wrong path was an error on the device, at
the moment a user pressed the link. The other gaps meant that an app coming
from Expo Router had to change code, and that a page on the web was empty until
its JavaScript ran.

React Navigation sets two limits. Its linking config has no param that spans
segments, and its drawer needs three native libraries that most apps do not
use.

## Decision

1. **Metro's config lists the routes as types.** `withRouter(config, {
directory })` from `@crosstive/router/metro` turns on `require.context` and
   writes `crosstive-routes.d.ts` beside `metro.config.js`: once when Metro
   loads its config, and again when a file under `app/` is added, moved, or
   removed. The app commits the file. A mistake in the file names stops Metro.
2. **A path is checked as it is typed.** `Link`, `Redirect`, and the methods of
   `useRouter` take a path that some file answers, with or without a value
   inside it, or `{ pathname, params }` with the params the file names. A
   `Screen`'s `name` is one of the layout's files. `useLocalSearchParams` takes
   the screen's path and returns its params. `Href`, `Route`, `RouteParams`,
   `LinkProps`, and `GenerateStaticParams` are exported. Until the routes are
   listed, every path is accepted, so an app without `withRouter` still compiles.
3. **`[...name].tsx` takes the rest of the URL** as an array of segments. It is a
   file, not a folder, and needs at least one segment.
4. **`Drawer` is `@crosstive/router/drawer`.** Its libraries are optional peer
   dependencies, so an app without a drawer installs none of them.
5. **`<Link asChild>` makes its one child the link.**
6. **`web.output` in `crosstive.json`** is `single` (the default, as before),
   `static`, or `server`. `static` renders each page to an HTML file, with the
   params `generateStaticParams` returns, and `404.html`. `server` writes
   `web/server.mjs`, whose default export has a `fetch` that answers a page
   request. The browser takes over a page rendered for its exact URL and draws
   any other anew, so a fallback page never causes a mismatch.
7. **What a web host serves is `web/dist/`**, for every output. It was `web/`
   itself, beside files a host must not serve.
8. **`Head` adds tags to a page's `<head>`** while its screen is in front. The
   title is the screen's `title` option, and the app's name without one.
9. **A module call fails while a server renders**, with `unavailable` and a
   message that names the member. A guessed value would differ from the
   device's and break the page.
10. **On the web a screen is drawn once it has been in front.** A page opened
    by its URL has the start screen underneath; it is not part of that page.

## Evidence

- `bun test` in `packages/router` covers catch-all URLs in both directions, the
  text of the types file, and a watched folder. `type-tests/` compiles right and
  wrong paths against a route table, and TypeScript's language service is asked
  what an editor offers inside `href=""`. The script that writes the HTML files is tested on its own.
- An app created from packed tarballs, with tabs, a param, a catch-all route, a
  `Redirect`, and a drawer, ran on an iPhone simulator (built with SwiftPM), on
  an Android phone (a release build), and in Chromium. On each: a typed link,
  `asChild`, the catch-all route from a link inside the app and by its URL, a
  start on a redirecting URL, and the drawer, opened by a swipe on the phones. A
  route added while Metro ran appeared in the types file and as a screen.
- Its `static` output opened in Chromium at 11 URLs and two widths. The app took
  each page over with no console error, and links, titles, and the back button
  then worked. Its `server` output answered in Node, Bun, and Deno with 200, 302,
  400, 404, and 405, and 60 requests at once each got their own page.
- The router is not checked on Apple TV.

## Consequences

- Upgrading from 0.0.1: wrap `metro.config.js` in `withRouter`, and serve
  `web/dist/` instead of `web/`.
- A path held in a plain `string` no longer compiles; it needs the type `Href`
  or a cast.
- `crosstive-routes.d.ts` changes with the files under `app/` and is part of the
  same commit.
- A static or server build bundles the app twice.
- There is no loader that runs only on the server. A page that loads data loads
  it on the server and again in the browser.

## Alternatives

- **Generate the types with a CLI command.** The developer has to run it after
  each new file. Metro already runs while the files change.
- **A type parameter that holds the route list.** Each `Link` would need it.
- **The drawer in the main entry.** Every app would install the animation
  libraries and their Babel plugin.
- **`static` as the default.** An app that reads a module while it draws builds
  today; it would stop building.
- **Default values for module calls on a server.** The page would show one value
  and the browser another.
