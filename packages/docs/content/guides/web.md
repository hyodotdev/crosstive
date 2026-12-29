---
title: Run on the web
description: Bundle a Crosstive app for the browser, choose between one page, HTML files, and a server, and handle what a browser cannot do.
---

The app's `web` script is [`crosstive build web`](/cli/build). It bundles your
code with React Native for Web and writes what a web host serves to
`web/dist/`.

```bash
npm run web
npx serve --single web/dist
```

The bundle is a release build. There is no web dev server or Fast Refresh yet,
so run `npm run web` again after a change.

## Choose what the build writes

`web.output` in `crosstive.json` sets it:

```json
{ "name": "MyApp", "web": { "output": "static" } }
```

| `web.output`          | `web/dist/` holds                                | Use it when                                                     |
| --------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| `single`, the default | `index.html`, which draws every screen           | The app is behind a sign-in, or search engines do not matter    |
| `static`              | An HTML file for each page                       | The pages are known when you build, such as a site or a catalog |
| `server`              | The files a page loads; `web/server.mjs` renders | A page depends on its URL, such as `/items/42` for any item     |

With `static` and `server` a visitor sees the page before the JavaScript
arrives, and a search engine reads it. The app then takes the page over
without drawing it again. Both need
[`@crosstive/router`](/guides/navigation), which a new app has.

## Serve one page

Every path has to return `index.html`, or opening `/items/42` directly is the
host's 404. `serve --single` above does that; other hosts call it a rewrite or a
single-page app setting.

## Serve HTML files

`app/about.tsx` becomes `about.html`, which most hosts serve at `/about`
([Vercel](https://vercel.com/docs/project-configuration#cleanurls) needs
`cleanUrls`). `404.html` answers the rest, and the app then opens the URL it
was asked for.

```bash
npx serve web/dist
```

A file with a param is rendered for the params it lists. Export
`generateStaticParams` from it:

```tsx
// app/items/[id].tsx
import type { GenerateStaticParams } from "@crosstive/router";

export const generateStaticParams: GenerateStaticParams<
  "/items/[id]"
> = async () => {
  const response = await fetch("https://example.com/items.json");
  const items: { id: string }[] = await response.json();
  return items.map(({ id }) => ({ id }));
};
```

An item it does not list still opens: the host answers with `404.html`, and
the app draws the page in the browser.

## Run the server

The build draws the start page once, so a mistake in the app stops the build and
not a visitor. The variables and APIs that page uses have to be there then too.

`web/server.mjs` exports an object with a `fetch` function that answers a
`Request` with the page's `Response`. Bun, Deno, and Cloudflare Workers run such
a module; set the host to serve `web/dist/` as static files in front of it. In
Node, connect it to `http`:

```js
// server.mjs, beside crosstive.json
import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import app from "./web/server.mjs";

async function answer(request, response) {
  const url = new URL(request.url, "http://localhost");
  const file = path.join("web/dist", path.normalize(url.pathname));
  if (path.extname(file)) {
    createReadStream(file)
      .on("error", () => response.writeHead(404).end())
      .pipe(response);
    return;
  }
  const page = await app.fetch(new Request(url, { method: request.method }));
  response.writeHead(page.status, Object.fromEntries(page.headers));
  response.end(await page.text());
}

createServer((request, response) => {
  answer(request, response).catch((error) => {
    console.error(error);
    if (!response.headersSent) response.writeHead(500);
    response.end();
  });
}).listen(3000);
```

A URL no file answers gets status 404, and a screen that renders `<Redirect>`
sends the browser to its `href` with status 302.

## Write pages a server can draw

While a server draws a page there is no device and no browser:

- **A module has no answer.** A call that returns a value fails with
  `unavailable`, and the build names the page and the member. Make it in an effect
  or an event handler, which run only in the browser:

  ```tsx
  const [theme, setTheme] = useState("light");
  useEffect(() => setTheme(Kv.get("theme") ?? "light"), []);
  ```

  A listener and a call that returns nothing do no harm outside a component: the
  server skips them, and the browser runs the same code again.

- **`window` and `document` do not exist.** Read them in an effect too.
- **The first drawing must be the same** on the server and in the browser, so
  it cannot use the time or a random value. `useColorScheme` and
  `useWindowDimensions` take care of this themselves: a page is drawn light and
  for a window of width 0, and then changes to the user's.

### Load data

A server draws what a component has when it renders. It waits for a component
that suspends, so `use(promise)` inside `<Suspense>` is in the page; the
browser then loads the same data once more. There is no loader function that
runs only on the server, so a page has no place for a secret.

## Modules in a browser

- **A module implemented in Rust** runs as WebAssembly, with the same values
  and errors as on a phone.
- **A module that wraps a platform API** runs where the browser has that API.
  Its page lists what the web supports.
- **A member the browser cannot do** does not crash the page: a value is `null`,
  an event never fires, and a Promise rejects with code `unavailable`. See
  [Platform-only members](/concepts/js-boundary-and-threads#platform-only-members).
- **The app's files belong to the tab opened last.** An earlier tab loads again
  when the user returns to it, so both show what was stored.

## Code for one platform

Metro picks a file by its extension: `Map.web.tsx` in a browser, `Map.tsx` or
`Map.native.tsx` on a phone. Use that for a screen whose native library has no
web version.

## Other libraries

A third-party library runs on the web only when it supports React Native for
Web. The router does; see
[Add screens and navigation](/guides/navigation#on-the-web).
