#!/usr/bin/env node

// Writes what the pages render their tables from: src/generated/cli.json, which
// is what `crosstive schema --json` prints, and src/generated/ui.json, the props
// of the components of `@crosstive/ui`. `--check` fails when a committed file is
// stale.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { docsRoot } from "../lib/content-files.mjs";
import { uiReference } from "./ui-reference.mjs";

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

for (const [file, data] of [
  ["cli.json", envelope.data],
  ["ui.json", uiReference()],
]) {
  const output = path.join(docsRoot, "src/generated", file);
  const shown = `packages/docs/src/generated/${file}`;
  const expected = `${JSON.stringify(data, null, 2)}\n`;
  const current = fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "";
  if (current === expected) {
    console.log(`${shown}: current.`);
  } else if (process.argv.includes("--check")) {
    console.error(
      `${shown} is stale. Run \`bun run generate\` in packages/docs.`,
    );
    process.exitCode = 1;
  } else {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, expected);
    console.log(`${shown}: written.`);
  }
}
