import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.join(import.meta.dir, "../bin/render-web.mjs");
const made: string[] = [];

/** Runs the script in a `web/` whose server bundle is `app`. */
function render(output: string, app: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "render-web-"));
  made.push(root);
  const web = path.join(root, "web");
  fs.mkdirSync(path.join(web, "dist"), { recursive: true });
  fs.writeFileSync(path.join(web, "index.html"), "`${template}`");
  fs.writeFileSync(
    path.join(web, "server.bundle.js"),
    `globalThis.crosstiveWebServer = { ${app} };`,
  );
  const { status, stdout, stderr } = spawnSync(
    "node",
    [SCRIPT, "web", output],
    { cwd: root, encoding: "utf8" },
  );
  const files = (fs.readdirSync(web, { recursive: true }) as string[])
    .filter((file) => fs.statSync(path.join(web, file)).isFile())
    .sort();
  return { status, stdout, stderr, files, web };
}

afterEach(() => {
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true });
});

const PAGES = `render: async (url, template) => ({ html: url + template }),`;

test("static writes a file for each page and 404.html", () => {
  const { status, files, web, stdout } = render(
    "static",
    `${PAGES} paths: async () => ["/", "/items", "/items/a%20b"],
     timer: setInterval(() => {}, 1000)`,
  );
  expect(status).toBe(0);
  expect(stdout).toContain("Rendered 3 pages");
  expect(files).toEqual([
    "dist/404.html",
    "dist/index.html",
    "dist/items.html",
    "dist/items/a b.html",
    "index.html",
  ]);
  expect(fs.readFileSync(path.join(web, "dist/items.html"), "utf8")).toBe(
    "/items`${template}`",
  );
});

test("server writes a module that answers requests", () => {
  const { status, files, web } = render(
    "server",
    `${PAGES} fetch: async (request, template) => new Response(request.url + template)`,
  );
  expect(status).toBe(0);
  expect(files).toEqual(["index.html", "server.mjs"]);
  const answer = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `import app from "./server.mjs";
       console.log(await (await app.fetch(new Request("http://a.test/b"))).text());`,
    ],
    { cwd: web, encoding: "utf8" },
  );
  expect(answer.stdout).toBe("http://a.test/b`${template}`\n");
});

test.each([
  ["static", "/settings"],
  ["server", "/"],
])("a page of %s that does not render fails the build", (output, url) => {
  const { status, stderr } = render(
    output,
    `render: async (url) => { throw new Error("Kv.get was called") },
     paths: async () => ["/settings"]`,
  );
  expect(status).toBe(1);
  expect(stderr).toStartWith(
    `The page ${url} did not render.\nError: Kv.get was called`,
  );
});

test("a param cannot write outside web/dist/", () => {
  const { status, stderr, files } = render(
    "static",
    `${PAGES} paths: async () => ["/..%2F..%2Fescaped"]`,
  );
  expect(status).toBe(1);
  expect(stderr).toContain("is outside web/dist/");
  expect(files).not.toContain("escaped.html");
});
