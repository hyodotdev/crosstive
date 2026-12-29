#!/usr/bin/env node

// The last step of `crosstive build web` when `web.output` renders pages:
//   render-web.mjs <web directory> static|server
// Puts the app's server bundle and its page in `server.mjs`, a module whose
// default export answers requests. `static` then asks it for every page.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [directory, output] = process.argv.slice(2);
const read = (file) => fs.readFileSync(path.join(directory, file), "utf8");
const server = path.join(directory, "server.mjs");

fs.writeFileSync(
  server,
  `// Written by \`crosstive build web\`. Serve dist/ beside it.
${read("server.bundle.js")}
const template = ${JSON.stringify(read("index.html"))};
const app = globalThis.crosstiveWebServer;
export const render = (url) => app.render(url, template);
export const paths = () => app.paths(template);
export default { fetch: (request) => app.fetch(request, template) };
`,
);
fs.rmSync(path.join(directory, "server.bundle.js"));

/** `/` → `index.html`, `/items/42` → `items/42.html`. */
const fileOf = (url) =>
  `${decodeURIComponent(url).replace(/^\//, "") || "index"}.html`;

const { paths, render } = await import(pathToFileURL(server).href);

const fail = (url) => (error) => {
  // Names only: the component is among them, and every place is server.mjs.
  const [message, ...frames] = String(error?.stack ?? error).split(/\n +at /);
  const trace = frames
    .slice(0, 8)
    .map((frame) => `\n    at ${frame.replace(/ \(.*\)$/, "")}`);
  console.error(`The page ${url} did not render.\n${message}${trace.join("")}`);
  process.exit(1);
};

if (output === "server") {
  // One page loads every file of the app, so a mistake shows here, not to a visitor.
  await render("/").catch(fail("/"));
  process.exit(0);
}

const dist = path.join(directory, "dist");
const write = (file, html) => {
  const target = path.resolve(dist, file);
  if (!target.startsWith(path.resolve(dist) + path.sep)) {
    throw new Error(`${file} is outside web/dist/.`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
};
const urls = await paths().catch(fail("/"));
for (const url of urls) {
  const page = await render(url).catch(fail(url));
  write(fileOf(url), page.html);
}
// Hosts answer an unknown URL with this file; the app then draws that URL.
write("404.html", (await render("/404")).html);
fs.rmSync(server);
const pages = urls.length === 1 ? "page" : "pages";
console.log(`Rendered ${urls.length} ${pages} to web/dist/.`);
// A timer the app's code started would keep Node running.
process.exit(0);
