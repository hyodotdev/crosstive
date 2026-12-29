#!/usr/bin/env node

// Makes an app from the working tree, as `crosstive create` and `crosstive add`
// make one from npm, so a round meets the fixes of the rounds before it. An app
// that is already in <dir> stays, and only its Crosstive packages change.
//
// Usage: node new-app.mjs <dir> [--with npm|pnpm|yarn|bun] [module]...
// Installs the app and prints the line that puts this tree's CLI in a shell.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const words = process.argv.slice(2);
const at = words.indexOf("--with");
const manager = at < 0 ? "npm" : words.splice(at, 2)[1];
const [target, ...modules] = words;
if (!target || !["npm", "pnpm", "yarn", "bun"].includes(manager)) {
  console.error(
    "Usage: new-app.mjs <dir> [--with npm|pnpm|yarn|bun] [module]...",
  );
  process.exit(1);
}

const app = path.resolve(target);
const run = (command, args, cwd, stdio = "inherit") =>
  execFileSync(command, args, { cwd, stdio, encoding: "utf8" });

run("cargo", ["build", "--quiet", "--locked", "-p", "crosstive-cli"], root);
const cli = path.join(root, "target/debug/crosstive");
const manifest = path.join(app, "package.json");
if (!fs.existsSync(manifest)) {
  run(cli, ["create", app, "--package-manager", manager], root);
}
if (modules.length > 0) run(cli, ["add", ...modules], app);

/** Packs a package as npm would, under a name that changes with its content. */
function pack(directory) {
  const out = path.join(app, ".packages");
  fs.mkdirSync(out, { recursive: true });
  const [{ filename }] = JSON.parse(
    run(
      "npm",
      ["pack", "--json", "--pack-destination", out],
      directory,
      "pipe",
    ),
  );
  const file = path.join(out, filename);
  const hash = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const name = filename.replace(/\.tgz$/, `-${hash.slice(0, 12)}.tgz`);
  fs.renameSync(file, path.join(out, name));
  return `file:.packages/${name}`;
}

const json = JSON.parse(fs.readFileSync(manifest, "utf8"));
for (const name of Object.keys(json.dependencies)) {
  if (name === "crosstive") {
    json.dependencies[name] = pack(path.join(root, "packages/core"));
  } else if (["@crosstive/router", "@crosstive/ui"].includes(name)) {
    json.dependencies[name] = pack(path.join(root, "packages", name.slice(11)));
  } else if (name.startsWith("@crosstive/")) {
    json.dependencies[name] = pack(path.join(root, "modules", name.slice(11)));
  }
}
if (manager === "yarn") {
  // Yarn 1 stops at an optional package of a version that npm does not have yet.
  const { optionalDependencies } = JSON.parse(
    fs.readFileSync(path.join(root, "packages/core/package.json"), "utf8"),
  );
  json.resolutions = Object.fromEntries(
    Object.keys(optionalDependencies).map((name) => [name, "*"]),
  );
}
fs.writeFileSync(manifest, `${JSON.stringify(json, null, 2)}\n`);
// Yarn 1 takes a package of `resolutions` for a needed one, also another platform's.
const flags = manager === "yarn" ? ["--ignore-platform"] : [];
run(manager, ["install", ...flags], app);
console.log(`\nexport CROSSTIVE_BINARY=${cli}`);
