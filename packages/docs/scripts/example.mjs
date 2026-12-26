#!/usr/bin/env node

// Builds the example apps for the web: apps/example into public/example, which
// the playground shows, and apps/ui into public/ui-example, which the pages of
// `@crosstive/ui` show. Name one of the two to build only that. apps/example
// needs the modules' WebAssembly (`bun run build:rust --platform web`), and each
// app its own `bun install`.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { docsRoot } from "../lib/content-files.mjs";

const APPS = { example: "example", ui: "ui-example" };

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !(name in APPS));
if (unknown.length > 0) {
  console.error(
    `There is no example app "${unknown[0]}". Name one of ${Object.keys(APPS).join(", ")}.`,
  );
  process.exit(1);
}

for (const [name, folder] of Object.entries(APPS)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  const app = path.join(docsRoot, "../../apps", name);
  const target = path.join(docsRoot, "public", folder);

  const { status } = spawnSync(
    "cargo",
    [
      ...["run", "--quiet", "--locked", "--manifest-path", "../../Cargo.toml"],
      ...["-p", "crosstive-cli", "--", "build", "web"],
    ],
    {
      cwd: app,
      stdio: "inherit",
      env: { ...process.env, EXAMPLE_PUBLIC_PATH: `/${folder}/assets` },
    },
  );
  if (status !== 0) process.exit(status ?? 1);

  // The build writes the assets where the page asks for them: example/assets.
  const built = path.join(app, "web/dist");
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  for (const [from, to] of [
    [folder, "."],
    ["fonts", "fonts"],
    ["index.bundle.js", "index.bundle.js"],
  ]) {
    if (!fs.existsSync(path.join(built, from))) continue;
    fs.cpSync(path.join(built, from), path.join(target, to), {
      recursive: true,
    });
  }
  // The app is not at the root of the site.
  const html = fs.readFileSync(path.join(built, "index.html"), "utf8");
  fs.writeFileSync(
    path.join(target, "index.html"),
    html
      .replace('src="/index.bundle.js"', 'src="index.bundle.js"')
      .replaceAll('url("/fonts/', 'url("fonts/'),
  );
  console.log(`Wrote apps/${name} to ${path.relative(process.cwd(), target)}.`);
}
