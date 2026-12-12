#!/usr/bin/env node

// Builds apps/example for the web and puts it in public/example, which the
// playground shows. Needs the modules' WebAssembly (`bun run build:rust
// --platform web`) and the example's own `bun install`.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { docsRoot } from "../lib/content-files.mjs";

const app = path.join(docsRoot, "../../apps/example");
const target = path.join(docsRoot, "public/example");

const { status } = spawnSync(
  "cargo",
  [
    ...["run", "--quiet", "--locked", "--manifest-path", "../../Cargo.toml"],
    ...["-p", "crosstive-cli", "--", "build", "web"],
  ],
  {
    cwd: app,
    stdio: "inherit",
    env: { ...process.env, EXAMPLE_PUBLIC_PATH: "/example/assets" },
  },
);
if (status !== 0) process.exit(status ?? 1);

// The build writes the assets where the page asks for them: example/assets.
const built = path.join(app, "web/dist");
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(path.join(built, "example"), target, { recursive: true });
fs.copyFileSync(
  path.join(built, "index.bundle.js"),
  path.join(target, "index.bundle.js"),
);
const html = fs.readFileSync(path.join(built, "index.html"), "utf8");
fs.writeFileSync(
  path.join(target, "index.html"),
  html.replace('src="/index.bundle.js"', 'src="index.bundle.js"'),
);
console.log(
  `Wrote the example app to ${path.relative(process.cwd(), target)}.`,
);
