#!/usr/bin/env node

// Enforces Version File Management in knowledge/internal/06-git-deployment.md:
// crosstive-versions.json mirrors `spec` and `crosstive`, the one version the
// runtime, the CLI, and every module are released at, and every manifest
// released under it carries the same number.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

export const MIRROR_FILE = "crosstive-versions.json";

/**
 * The manifests released under each mirror key. `spec` is the module spec
 * format, which no manifest carries: the mirror is its only home. Modules
 * follow `crosstive` too; `auditVersions` finds them under `modules/`.
 */
export const MIRRORED = Object.freeze({
  spec: [],
  crosstive: [
    "crates/crosstive/Cargo.toml",
    "crates/crosstive-macros/Cargo.toml",
    "crates/crosstive-runtime/Cargo.toml",
    "packages/core/package.json",
    "packages/core/CrosstiveRuntime.podspec",
    "packages/router/package.json",
    "packages/ui/package.json",
    "crates/crosstive-cli/Cargo.toml",
    "crates/crosstive-codegen/Cargo.toml",
    "crates/crosstive-ir/Cargo.toml",
    // The plugin's skills run the CLI's briefs, so it is released with it.
    "plugins/crosstive/.claude-plugin/plugin.json",
    "plugins/crosstive/.codex-plugin/plugin.json",
  ],
});

const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u;

/** How each kind of manifest states its version. */
const READERS = Object.freeze({
  ".json": (text) => JSON.parse(text).version,
  ".toml": (text) =>
    text.match(/^\[package\][^[]*?^version\s*=\s*"([^"]+)"/msu)?.[1],
  ".podspec": (text) => text.match(/\.version\s*=\s*['"]([^'"]+)['"]/u)?.[1],
});

/** Problems with the mirror and the manifests under the repository `root`. */
export function auditVersions(root = repositoryRoot) {
  const problems = [];
  const mirrorPath = path.join(root, MIRROR_FILE);
  if (!fs.existsSync(mirrorPath)) return [`${MIRROR_FILE} is missing`];
  const mirror = JSON.parse(fs.readFileSync(mirrorPath, "utf8"));

  const keys = Object.keys(MIRRORED);
  for (const key of Object.keys(mirror)) {
    if (!keys.includes(key)) {
      problems.push(
        `${MIRROR_FILE} has the key "${key}"; it mirrors only ${keys.join(", ")}`,
      );
    }
  }

  for (const [key, manifests] of Object.entries(MIRRORED)) {
    const expected = mirror[key];
    if (typeof expected !== "string" || !VERSION.test(expected)) {
      problems.push(`${MIRROR_FILE} "${key}" is not a version`);
      continue;
    }
    for (const manifest of manifests) {
      const file = path.join(root, manifest);
      if (!fs.existsSync(file)) {
        problems.push(
          `${manifest} is missing; update MIRRORED in ${path.basename(scriptPath)}`,
        );
        continue;
      }
      const read = READERS[path.extname(manifest)];
      const actual = read(fs.readFileSync(file, "utf8"));
      if (actual !== expected) {
        problems.push(
          `${manifest} is at ${actual ?? "no version"}; ${MIRROR_FILE} "${key}" is ${expected}`,
        );
      }
    }
  }

  const release = mirror.crosstive;

  // A library is released with the modules it names, at the same version.
  for (const manifest of MIRRORED.crosstive) {
    const file = path.join(root, manifest);
    if (path.extname(manifest) !== ".json" || !fs.existsSync(file)) continue;
    const { peerDependencies = {} } = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const [name, version] of Object.entries(peerDependencies)) {
      if (name.startsWith("@crosstive/") && version !== release) {
        problems.push(
          `${manifest} needs ${name} ${version}; ${MIRROR_FILE} "crosstive" is ${release}`,
        );
      }
    }
  }

  // A module is released with the runtime it names, at the same version.
  const modulesRoot = path.join(root, "modules");
  const modules = fs.existsSync(modulesRoot)
    ? fs.readdirSync(modulesRoot).sort()
    : [];
  for (const directory of modules) {
    const manifest = `modules/${directory}/package.json`;
    const file = path.join(root, manifest);
    if (!fs.existsSync(file)) continue;
    const { version, peerDependencies } = JSON.parse(
      fs.readFileSync(file, "utf8"),
    );
    if (version !== release) {
      problems.push(
        `${manifest} is at ${version ?? "no version"}; ${MIRROR_FILE} "crosstive" is ${release}`,
      );
    }
    const runtime = peerDependencies?.crosstive;
    if (runtime !== release) {
      problems.push(
        `${manifest} needs crosstive ${runtime ?? "(no peer dependency)"}; ${MIRROR_FILE} "crosstive" is ${release}`,
      );
    }
  }

  // A crate with no key would be released at a version nothing checks.
  const cratesRoot = path.join(root, "crates");
  const assigned = Object.values(MIRRORED).flat();
  const crates = fs.existsSync(cratesRoot)
    ? fs.readdirSync(cratesRoot, { withFileTypes: true })
    : [];
  for (const entry of crates) {
    const manifest = `crates/${entry.name}/Cargo.toml`;
    if (
      entry.isDirectory() &&
      fs.existsSync(path.join(root, manifest)) &&
      !assigned.includes(manifest)
    ) {
      problems.push(
        `${manifest} follows no mirror key; add it to MIRRORED in ${path.basename(scriptPath)}`,
      );
    }
  }
  return problems;
}

function main() {
  const problems = auditVersions();
  if (problems.length > 0) {
    console.error("Version audit failed:\n");
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log("Version audit passed.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  main();
}
