#!/usr/bin/env node

// Enforces Version File Management in knowledge/internal/06-git-deployment.md:
// crosstive-versions.json mirrors `spec` and `crosstive`, the version of the
// runtime and the CLI. A module or a library is at that version too, or above
// it after a release of its own, and names the runtime it was built for.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

export const MIRROR_FILE = "crosstive-versions.json";

/**
 * The manifests released under each mirror key. `spec` is the module spec
 * format, which no manifest carries: the mirror is its only home.
 */
export const MIRRORED = Object.freeze({
  spec: [],
  crosstive: [
    "crates/crosstive/Cargo.toml",
    "crates/crosstive-macros/Cargo.toml",
    "crates/crosstive-runtime/Cargo.toml",
    "packages/core/package.json",
    "packages/core/CrosstiveRuntime.podspec",
    "crates/crosstive-cli/Cargo.toml",
    "crates/crosstive-codegen/Cargo.toml",
    "crates/crosstive-ir/Cargo.toml",
    // The plugin's skills run the CLI's briefs, so it is released with it.
    "plugins/crosstive/.claude-plugin/plugin.json",
    "plugins/crosstive/.codex-plugin/plugin.json",
  ],
});

/** The JavaScript packages that are released as a module is. */
export const LIBRARIES = Object.freeze(["packages/router", "packages/ui"]);

const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u;

/** How each kind of manifest states its version. */
const READERS = Object.freeze({
  ".json": (text) => JSON.parse(text).version,
  ".toml": (text) =>
    text.match(/^\[package\][^[]*?^version\s*=\s*"([^"]+)"/msu)?.[1],
  ".podspec": (text) => text.match(/\.version\s*=\s*['"]([^'"]+)['"]/u)?.[1],
});

/**
 * The packages that can be released on their own, modules first: where each
 * is and its `package.json`.
 */
export function packages(root = repositoryRoot) {
  const modules = path.join(root, "modules");
  return [
    ...(fs.existsSync(modules) ? fs.readdirSync(modules).sort() : []).map(
      (name) => `modules/${name}`,
    ),
    ...LIBRARIES,
  ]
    .map((directory) => ({
      directory,
      file: path.join(root, directory, "package.json"),
    }))
    .filter(({ file }) => fs.existsSync(file))
    .map(({ directory, file }) => ({
      directory,
      manifest: JSON.parse(fs.readFileSync(file, "utf8")),
    }));
}

const numbers = (version) => version.split(/[-+]/u)[0].split(".").map(Number);

/** Whether `version` is `base`, or a later patch of a `base` that is stable. */
function isPatchOf(version, base) {
  if (version === base) return true;
  if (!/^[\d.]+$/u.test(`${version}${base}`)) return false;
  const [a, b] = [numbers(version), numbers(base)];
  return a[0] === b[0] && a[1] === b[1] && a[2] > b[2];
}

/**
 * The version of the last release in the tree: the runtime's, or the one of
 * the packages released on their own since.
 */
export function treeVersion(root = repositoryRoot) {
  const { crosstive } = JSON.parse(
    fs.readFileSync(path.join(root, MIRROR_FILE), "utf8"),
  );
  return packages(root)
    .map(({ manifest }) => manifest.version)
    .filter((version) => version && isPatchOf(version, crosstive))
    .reduce(
      (last, version) =>
        numbers(version)[2] > numbers(last)[2] ? version : last,
      crosstive,
    );
}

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
  const released = packages(root);
  const versions = new Map(
    released.map(({ manifest }) => [manifest.name, manifest.version]),
  );
  for (const { directory, manifest } of released) {
    const file = `${directory}/package.json`;
    const { version, peerDependencies = {} } = manifest;
    if (!version || !isPatchOf(version, release)) {
      problems.push(
        `${file} is at ${version ?? "no version"}; it needs ${release} or a later patch of it`,
      );
    }
    // The one runtime it was built for, and that was tested with it.
    if (peerDependencies.crosstive !== release) {
      problems.push(
        `${file} needs crosstive ${peerDependencies.crosstive ?? "(no peer dependency)"}; ${MIRROR_FILE} "crosstive" is ${release}`,
      );
    }
    for (const [name, needed] of Object.entries(peerDependencies)) {
      if (name.startsWith("@crosstive/") && needed !== versions.get(name)) {
        problems.push(
          `${file} needs ${name} ${needed}; the tree has ${versions.get(name) ?? "none"}`,
        );
      }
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
