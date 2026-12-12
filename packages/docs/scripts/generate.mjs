#!/usr/bin/env node

// Writes src/generated/cli.json: what `crosstive schema --json` prints. The
// CLI pages render their flag and code tables from it. `--check` fails when
// the committed file is stale.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { docsRoot } from "../lib/content-files.mjs";

const output = path.join(docsRoot, "src/generated/cli.json");
const repositoryRoot = path.resolve(docsRoot, "../..");

const envelope = JSON.parse(
  execFileSync(
    "cargo",
    [
      "run",
      "--quiet",
      "--locked",
      "-p",
      "crosstive-cli",
      "--",
      "schema",
      "--json",
    ],
    { cwd: repositoryRoot, encoding: "utf8" },
  ),
);
const expected = `${JSON.stringify(envelope.data, null, 2)}\n`;
const current = fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "";

if (current === expected) {
  console.log("packages/docs/src/generated/cli.json: current.");
} else if (process.argv.includes("--check")) {
  console.error(
    "packages/docs/src/generated/cli.json is stale. Run `bun run generate` in packages/docs.",
  );
  process.exitCode = 1;
} else {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, expected);
  console.log("packages/docs/src/generated/cli.json: written.");
}
