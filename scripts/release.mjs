#!/usr/bin/env node

// Plans and applies a release as knowledge/internal/06-git-deployment.md
// describes it: which versions change, which files state them, and the order
// packages publish in. `plan` writes nothing and is safe anywhere. `bump` and
// `publish` belong to a release run.
//
// Usage:
//   node scripts/release.mjs plan    [--bump <bump>] [--spec <bump>]
//   node scripts/release.mjs bump    <the same flags> --plan <file>
//   node scripts/release.mjs publish --plan <file> --tarballs <dir> [--dry-run]
//
// The runtime, the CLI, and every implemented module are released together
// at one version, `crosstive` in crosstive-versions.json. A bump is `none`
// (no release, the default), `current` (publish the version already in the
// tree), `patch`, `minor`, `major`, or an exact version. `--spec` moves the
// spec format version alone.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { releaseTag } from "../packages/docs/lib/content.mjs";
import { MIRROR_FILE, MIRRORED } from "./audit-versions.mjs";
import { cliPackageName, targets } from "./pack-npm.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

/** npm name of the runtime package, which also carries the CLI launcher. */
const RUNTIME_PACKAGE = "crosstive";
const CORE_MANIFEST = "packages/core/package.json";
/** The JavaScript packages released with the runtime, by their directory. */
const LIBRARIES = Object.freeze({
  "packages/router": "@crosstive/router",
  "packages/ui": "@crosstive/ui",
});
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.]+))?$/u;
const STEPS = Object.freeze(["major", "minor", "patch"]);

const read = (root, relative) =>
  fs.readFileSync(path.join(root, relative), "utf8");
const readJson = (root, relative) => JSON.parse(read(root, relative));

/** The numbers of `version` and its pre-release, `null` when it has none. */
function parseVersion(version) {
  const match = version.match(VERSION);
  return match && { numbers: match.slice(1, 4).map(Number), pre: match[4] };
}

/** Semver order of two pre-releases; a release (`undefined`) is above any. */
function comparePre(left, right) {
  if (left === right) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  const [a, b] = [left.split("."), right.split(".")];
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if (a[index] === b[index]) continue;
    if (a[index] === undefined) return -1;
    if (b[index] === undefined) return 1;
    const numeric = [a[index], b[index]].map((part) => /^\d+$/u.test(part));
    if (numeric[0] && numeric[1]) return Number(a[index]) - Number(b[index]);
    if (numeric[0] !== numeric[1]) return numeric[0] ? -1 : 1;
    return a[index] < b[index] ? -1 : 1;
  }
  return 0;
}

/** The npm dist-tag of `version`: a pre-release goes under its first word. */
export const distTag = (version) =>
  parseVersion(version)?.pre?.split(".")[0] ?? "latest";

/** `current` moved by `bump`; `null` when the package is not in the release. */
export function nextVersion(current, bump) {
  if (bump === "none") return null;
  if (bump === "current") return current;
  const from = parseVersion(current);
  if (!from) throw new Error(`"${current}" is not a version`);
  const step = STEPS.indexOf(bump);
  if (step >= 0) {
    // A pre-release of `1.2.3` is already below `1.2.3`.
    if (from.pre && from.numbers.slice(step + 1).every((one) => one === 0)) {
      return from.numbers.join(".");
    }
    return from.numbers
      .map((number, index) =>
        index < step ? number : index === step ? number + 1 : 0,
      )
      .join(".");
  }
  const exact = parseVersion(bump);
  if (!exact) {
    throw new Error(
      `"${bump}" is not a bump: none, current, ${STEPS.toReversed().join(", ")}, or a version`,
    );
  }
  const difference =
    exact.numbers
      .map((number, index) => number - from.numbers[index])
      .find((one) => one !== 0) ?? comparePre(exact.pre, from.pre);
  if (difference <= 0) {
    throw new Error(`${bump} is not above the current version ${current}`);
  }
  return bump;
}

/** The crates of the release: manifest, name, and whether crates.io takes it. */
function crates(root) {
  return MIRRORED.crosstive
    .filter((manifest) => manifest.endsWith("Cargo.toml"))
    .map((manifest) => {
      const text = read(root, manifest);
      return {
        manifest,
        name: text.match(/^\[package\][^[]*?^name\s*=\s*"([^"]+)"/msu)[1],
        publishable: /^publish\s*=\s*true$/mu.test(text),
      };
    });
}

/** The versions in the tree and the official modules. */
export function readState(root = repositoryRoot) {
  const modulesRoot = path.join(root, "modules");
  const modules = fs.existsSync(modulesRoot)
    ? fs
        .readdirSync(modulesRoot)
        .filter((name) =>
          fs.existsSync(path.join(modulesRoot, name, "crosstive-module.json")),
        )
        .sort()
        .map((directory) => {
          const manifest = readJson(root, `modules/${directory}/package.json`);
          return {
            directory,
            package: manifest.name,
            implemented:
              readJson(root, `modules/${directory}/crosstive-module.json`)
                .status === "implemented",
          };
        })
    : [];
  return { ...readJson(root, MIRROR_FILE), modules };
}

/**
 * What a release changes and publishes: the runtime, the CLI, the libraries,
 * and every implemented module, all at the one new version.
 * @param {ReturnType<typeof readState>} state
 * @param {{bump?: string, spec?: string}} request
 */
export function planRelease(state, request, root = repositoryRoot) {
  const change = (from, bump) => {
    const to = nextVersion(from, bump ?? "none");
    return { from, to, changed: to !== null && to !== from };
  };
  const spec = change(state.spec, request.spec);
  const release = change(state.crosstive, request.bump);
  const modules = state.modules.filter((module) => module.implemented);

  // Runtime crates, modules, the libraries, which use modules, CLI binaries,
  // then the package users install.
  const publish = [];
  const version = release.to;
  if (version) {
    for (const crate of crates(root).filter((one) => one.publishable)) {
      publish.push({ registry: "crates.io", name: crate.name, version });
    }
    for (const module of modules) {
      publish.push({ registry: "npm", name: module.package, version });
    }
    for (const name of Object.values(LIBRARIES)) {
      publish.push({ registry: "npm", name, version });
    }
    for (const target of targets(root)) {
      publish.push({ registry: "npm", name: cliPackageName(target), version });
    }
    publish.push({ registry: "npm", name: RUNTIME_PACKAGE, version });
  }
  const tags = version ? [releaseTag(version)] : [];
  return { spec, release, modules, publish, tags };
}

/** Every `Cargo.toml` of the workspace, relative to `root`. */
function cargoManifests(root, directory = "") {
  return fs
    .readdirSync(path.join(root, directory), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = path.posix.join(directory, entry.name);
      if (entry.isDirectory()) {
        return ["node_modules", "target", "dist", "apps"].includes(
          entry.name,
        ) || entry.name.startsWith(".")
          ? []
          : cargoManifests(root, relative);
      }
      return entry.name === "Cargo.toml" ? [relative] : [];
    });
}

/** How each kind of manifest restates its own version. */
const WRITERS = Object.freeze({
  ".json": (text, version) =>
    text.replace(/^(\s*"version":\s*")[^"]+/mu, `$1${version}`),
  ".toml": (text, version) =>
    text.replace(
      /^(\[package\][^[]*?^version\s*=\s*")[^"]+/msu,
      `$1${version}`,
    ),
  ".podspec": (text, version) =>
    text.replace(/(\.version\s*=\s*['"])[^'"]+/u, `$1${version}`),
});

/** Writes the versions of `plan` into every file that states one. */
export function applyBump(plan, root = repositoryRoot) {
  const edit = (relative, change) => {
    const before = read(root, relative);
    const after = change(before);
    if (after !== before) fs.writeFileSync(path.join(root, relative), after);
  };
  const setJson = (relative, change) =>
    edit(relative, (text) => {
      const manifest = JSON.parse(text);
      change(manifest);
      return `${JSON.stringify(manifest, null, 2)}\n`;
    });

  const moved = Object.fromEntries(
    [
      ["spec", plan.spec],
      ["crosstive", plan.release],
    ]
      .filter(([, change]) => change.changed)
      .map(([key, change]) => [key, change.to]),
  );
  setJson(MIRROR_FILE, (mirror) => Object.assign(mirror, moved));

  for (const [key, version] of Object.entries(moved)) {
    for (const manifest of MIRRORED[key]) {
      edit(manifest, (text) => WRITERS[path.extname(manifest)](text, version));
    }
  }
  const version = moved.crosstive;
  if (!version) return;

  // A path dependency also states the version it expects.
  const names = crates(root).map((crate) => crate.name);
  for (const manifest of cargoManifests(root)) {
    edit(manifest, (text) =>
      names.reduce(
        (result, name) =>
          result.replace(
            new RegExp(
              `^(${name}\\s*=\\s*\\{\\s*version\\s*=\\s*")[^"]+`,
              "mu",
            ),
            `$1${version}`,
          ),
        text,
      ),
    );
  }
  setJson(CORE_MANIFEST, (manifest) => {
    for (const name of Object.keys(manifest.optionalDependencies)) {
      manifest.optionalDependencies[name] = version;
    }
  });
  // A library names the modules it uses at the version it is released with.
  for (const directory of Object.keys(LIBRARIES)) {
    setJson(`${directory}/package.json`, ({ peerDependencies = {} }) => {
      for (const name of Object.keys(peerDependencies)) {
        if (name.startsWith("@crosstive/")) peerDependencies[name] = version;
      }
    });
  }
  // Every module, a draft too, so the tree keeps one version.
  for (const module of readState(root).modules) {
    setJson(`modules/${module.directory}/package.json`, (manifest) => {
      manifest.version = version;
      manifest.peerDependencies[RUNTIME_PACKAGE] = version;
    });
  }
}

/** File name `npm pack` gives a package: `@crosstive/kv` → `crosstive-kv-1.0.0.tgz`. */
export const tarballName = (name, version) =>
  `${name.replace(/^@/u, "").replace("/", "-")}-${version}.tgz`;

/** Pause between two lookups of an upload, and how many to make: 30 minutes. */
const LOOKUP_PAUSE = 15_000;
const LOOKUPS = 120;

/** How often one lookup is tried before a registry that does not answer stops the release. */
const LOOKUP_TRIES = 5;

/** Whether a registry has `item`, asking again when the lookup itself fails. */
async function isPublished(item, tools) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await tools.published(item);
    } catch (error) {
      if (attempt === LOOKUP_TRIES) {
        throw new Error(`could not look up ${item.name}: ${error.message}`, {
          cause: error,
        });
      }
      await tools.pause(LOOKUP_PAUSE);
    }
  }
}

/**
 * Waits until the registries serve every one of `items`. npm scans an upload
 * for minutes before it serves it, and `crosstive` must not be installable
 * before the packages it installs.
 */
async function untilServed(items, tools) {
  let waiting = items;
  for (let lookup = 0; lookup < LOOKUPS; lookup += 1) {
    const served = await Promise.all(
      waiting.map((item) => isPublished(item, tools)),
    );
    waiting = waiting.filter((_, index) => !served[index]);
    if (waiting.length === 0) return;
    await tools.pause(LOOKUP_PAUSE);
  }
  throw new Error(
    `not served yet: ${waiting.map((item) => item.name).join(", ")}; run publish again later`,
  );
}

/**
 * Publishes what `plan` lists, in its order, skipping a version a registry
 * already has so a failed release can be run again. `tools` are the commands
 * and lookups, replaced in tests.
 */
export async function publishRelease(plan, options, tools) {
  const { tarballs, dryRun } = options;
  const done = dryRun ? "checked" : "published";
  const log = [];
  const pending = [];
  for (const item of plan.publish) {
    if (await isPublished(item, tools)) {
      log.push(
        `skipped ${item.name}@${item.version}: ${item.registry} already has it`,
      );
    } else {
      pending.push(item);
    }
  }

  const npm = pending.filter((item) => item.registry === "npm");
  const tarball = (item) =>
    path.join(tarballs, tarballName(item.name, item.version));
  const missing = npm.map(tarball).filter((file) => !fs.existsSync(file));
  if (missing.length > 0) {
    throw new Error(
      `missing ${missing.join(", ")}; run scripts/pack-npm.mjs first`,
    );
  }

  // One cargo call publishes the crates in dependency order.
  const names = pending
    .filter((item) => item.registry === "crates.io")
    .map((item) => item.name);
  if (names.length > 0) {
    tools.run("cargo", [
      "publish",
      "--locked",
      ...names.flatMap((name) => ["-p", name]),
      // A dry run packages the bumped tree before anything is committed.
      ...(dryRun ? ["--dry-run", "--allow-dirty"] : []),
    ]);
    log.push(`${done} the crates ${names.join(", ")}`);
  }
  for (const item of npm) {
    if (!dryRun && item.name === RUNTIME_PACKAGE) {
      await untilServed(
        plan.publish.filter((other) => other !== item),
        tools,
      );
    }
    tools.run("npm", [
      "publish",
      tarball(item),
      "--access",
      "public",
      "--tag",
      distTag(item.version),
      ...(dryRun ? ["--dry-run"] : []),
    ]);
    log.push(`${done} ${item.name}@${item.version}`);
  }
  return log;
}

const REGISTRY_TOOLS = Object.freeze({
  run: (command, args) =>
    execFileSync(command, args, { cwd: repositoryRoot, stdio: "inherit" }),
  published: async ({ registry, name, version }) => {
    const url =
      registry === "npm"
        ? `https://registry.npmjs.org/${name.replace("/", "%2F")}/${version}`
        : `https://crates.io/api/v1/crates/${name}/${version}`;
    const response = await fetch(url, {
      headers: { "user-agent": "crosstive-release" },
    });
    if (response.ok) return true;
    if (response.status === 404) return false;
    throw new Error(`${url} answered ${response.status}`);
  },
  pause: (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
});

function parseArguments(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    if (!flag.startsWith("--")) throw new Error(`Unknown argument ${flag}`);
    if (flag === "--dry-run") {
      options.dryRun = true;
    } else {
      index += 1;
      if (rest[index] === undefined) throw new Error(`${flag} needs a value`);
      options[flag.slice(2)] = rest[index];
    }
  }
  return { command, options };
}

async function main() {
  const { command, options } = parseArguments(process.argv.slice(2));
  if (command === "plan" || command === "bump") {
    const plan = planRelease(readState(), options);
    if (command === "bump") {
      if (!options.plan) throw new Error("bump needs --plan <file>");
      applyBump(plan);
      fs.mkdirSync(path.dirname(path.resolve(options.plan)), {
        recursive: true,
      });
      fs.writeFileSync(options.plan, `${JSON.stringify(plan, null, 2)}\n`);
    }
    console.log(JSON.stringify(plan, null, 2));
  } else if (command === "publish") {
    if (!options.plan || !options.tarballs) {
      throw new Error("publish needs --plan <file> and --tarballs <dir>");
    }
    const plan = JSON.parse(fs.readFileSync(options.plan, "utf8"));
    const log = await publishRelease(
      plan,
      { tarballs: path.resolve(options.tarballs), dryRun: !!options.dryRun },
      REGISTRY_TOOLS,
    );
    for (const line of log) console.log(line);
  } else {
    throw new Error(
      "Usage: release.mjs plan|bump|publish; see the file header",
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
