#!/usr/bin/env node

// Writes one HTML file per page into dist/client, so the first response of
// every URL carries the page's text, title, description, and canonical URL,
// and draws the picture a shared link shows.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { docsRoot, readSite } from "../lib/content-files.mjs";
import { shareImage, touchIcon } from "./share-images.mjs";

const client = path.join(docsRoot, "dist/client");
const template = fs.readFileSync(path.join(client, "index.html"), "utf8");
const { NOT_FOUND, render, routes, shareImagePath } = await import(
  pathToFileURL(path.join(docsRoot, "dist/server/entry-server.js")).href
);
const site = readSite();

// A route with pages below it, such as `/cli` above `/cli/build`.
const parents = new Set(
  routes.map((route) => route.slice(0, route.lastIndexOf("/"))),
);

for (const route of routes) {
  const { html, head, card } = await render(route);
  const page = template
    .replace("<!--head-->", head)
    // The client hydrates only the page this file holds; see entry-client.tsx.
    .replace(
      '<div id="app"><!--app-->',
      `<div id="app" data-route="${route}">${html}`,
    );
  // GitHub Pages serves `cli/build.html` at `/cli/build`. A parent also
  // gets `cli/index.html`, in case `/cli` resolves to the directory first.
  const files =
    route === "/"
      ? ["index.html"]
      : [
          `${route.slice(1)}.html`,
          ...(parents.has(route) ? [`${route.slice(1)}/index.html`] : []),
        ];
  for (const file of files) {
    const target = path.join(client, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, page);
  }
  // The not-found page has no card: nobody shares it on purpose.
  if (card !== undefined) {
    const target = path.join(client, shareImagePath(route));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, await shareImage(site, card));
  }
}
fs.writeFileSync(path.join(client, "apple-touch-icon.png"), await touchIcon());

const listed = routes.filter((route) => route !== NOT_FOUND);
fs.writeFileSync(
  path.join(client, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed
    .map(
      (route) =>
        `  <url><loc>${site.url}${route === "/" ? "" : route}</loc></url>`,
    )
    .join("\n")}\n</urlset>\n`,
);
fs.writeFileSync(
  path.join(client, "robots.txt"),
  `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`,
);
console.log(
  `Prerendered ${routes.length} pages into ${path.relative(process.cwd(), client)}.`,
);
