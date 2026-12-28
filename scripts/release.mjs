#!/usr/bin/env node

// Plans and applies a release as knowledge/internal/06-git-deployment.md
// describes it: which versions change, which files state them, and the order
// packages publish in. `plan` writes nothing and is safe anywhere. `bump` and
// `publish` belong to a release run.
//
// Usage:
//   node scripts/release.mjs plan    [--bump <bump>] [--spec <bump>]
//   node scripts/release.mjs plan    --only <package>[,<package>...]
//   node scripts/release.mjs bump    <the same flags> --plan <file>
//   node scripts/release.mjs publish --plan <file> --tarballs <dir> [--dry-run]
//
// `--bump` releases the runtime, the CLI, and every implemented module at one
// version. It is `none` (no release, the default), `current` (publish what the
// tree holds at its last version), `patch`, `minor`, `major`, or an exact
// version. `--only` releases the named modules or libraries, such as `audio`
// or `ui`, at the next patch version, for the runtime that is out. `--spec`
// moves the spec format version alone.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { releaseTag } from "../packages/docs/lib/content.mjs";
import {
  LIBRARIES,
  MIRROR_FILE,
  MIRRORED,
  packages,
  treeVersion,
} from "./audit-versions.mjs";
import { cliPackageName, targets } from "./pack-npm.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

/** npm name of the runtime package, which also carries the CLI launcher. */
const RUNTIME_PACKAGE = "crosstive";
const CORE_MANIFEST = "packages/core/package.json";
/**
 * What a module is built from and runs on. A package is released on its own
 * only while these are as the runtime that is out has them.
 */
const SHARED = Object.freeze([
  "crates/crosstive",
  "crates/crosstive-codegen",
  "crates/crosstive-ir",
  "crates/crosstive-macros",
  "crates/crosstive-runtime",
  "packages/core",
  "rust-toolchain.toml",
]);
/** What reads a module's `crosstive-module.json`. */
const DECLARATION_READERS = Object.freeze([
  "crates/crosstive-cli/src",
  "packages/template",
]);
/** Files under those that reach no app. */
const UNSHIPPED = Object.freeze([
  ":(exclude,glob)**/*.md",
  ":(exclude,glob)**/*.test.*",
  ":(exclude,glob)**/tests/**",
]);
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

/** The versions in the tree and the packages released under them. */
export function readState(root = repositoryRoot) {
  return {
    ...readJson(root, MIRROR_FILE),
    tree: treeVersion(root),
    packages: packages(root).map(({ directory, manifest }) => {
      const isModule = !LIBRARIES.includes(directory);
      const ir = `${directory}/spec.ir.json`;
      return {
        directory,
        name: manifest.name,
        version: manifest.version,
        needs: Object.keys(manifest.peerDependencies ?? {}),
        implemented:
          !isModule ||
          readJson(root, `${directory}/crosstive-module.json`).status ===
            "implemented",
        rust:
          isModule &&
          fs.existsSync(path.join(root, ir)) &&
          readJson(root, ir).kind === "rust",
      };
    }),
  };
}

/** The packages `only` names, and those that name one of them as a peer. */
function selectPackages(state, only) {
  const selected = new Set(
    only.split(",").map((word) => {
      const name = `@crosstive/${word.trim().replace(/^@crosstive\//u, "")}`;
      const found = state.packages.find((one) => one.name === name);
      if (!found) throw new Error(`${name} is not a module or a library`);
      if (!found.implemented) throw new Error(`${name} is not implemented`);
      return name;
    }),
  );
  return state.packages.filter(
    (one) =>
      selected.has(one.name) || one.needs.some((name) => selected.has(name)),
  );
}

/**
 * What a release changes and publishes: the runtime, the CLI, and every
 * implemented package at one new version, or some packages alone.
 * @param {ReturnType<typeof readState>} state
 * @param {{bump?: string, only?: string, spec?: string}} request
 */
export function planRelease(state, request, root = repositoryRoot) {
  const { only, bump = "none" } = request;
  if (only && (request.bump || request.spec)) {
    throw new Error(
      "--only is a patch of the packages it names; leave out --bump and --spec",
    );
  }
  if (only && state.tree.includes("-")) {
    throw new Error(`${state.tree} is a pre-release; release everything`);
  }
  const change = (from, step) => {
    const to = nextVersion(from, step);
    return { from, to, changed: to !== null && to !== from };
  };
  const spec = change(state.spec, request.spec ?? "none");
  // One count of versions, so a release's number and its tag are its own.
  const release = change(state.tree, only ? "patch" : bump);
  const version = release.to;
  const alone = only
    ? true
    : bump === "current" && state.tree !== state.crosstive;
  const implemented = state.packages.filter((one) => one.implemented);
  const selected = !version
    ? []
    : only
      ? selectPackages(state, only)
      : alone
        ? implemented.filter((one) => one.version === version)
        : implemented;

  // Runtime crates, modules, the libraries, which use modules, CLI binaries,
  // then the package users install.
  const npm = (name) => ({ registry: "npm", name, version });
  const publish = selected.map((one) => npm(one.name));
  if (version && !alone) {
    publish.unshift(
      ...crates(root)
        .filter((one) => one.publishable)
        .map(({ name }) => ({ registry: "crates.io", name, version })),
    );
    publish.push(
      ...targets(root).map((target) => npm(cliPackageName(target))),
      npm(RUNTIME_PACKAGE),
    );
  }
  return {
    spec,
    release,
    /** The runtime the packages are for: theirs, or the one that is out. */
    runtime: alone ? state.crosstive : version,
    alone,
    packages: selected.map((one) => one.directory),
    rust: selected
      .filter((one) => one.rust)
      .map((one) => path.basename(one.directory)),
    publish,
    tags: version ? [releaseTag(version)] : [],
  };
}

/**
 * Why the packages of `plan` cannot be released alone: something they are
 * built from is not what the runtime that is out was built from, so nobody
 * has run the two together.
 */
export function aloneProblems(plan, root = repositoryRoot) {
  if (!plan.alone) return [];
  const tag = releaseTag(plan.runtime);
  // A git hook exports `GIT_DIR` and others; without them `root` decides.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  try {
    git("rev-parse", "--verify", `${tag}^{commit}`);
  } catch {
    return [`the tag ${tag} is not here; run \`git fetch --tags\``];
  }
  const changed = (paths) =>
    git("diff", "--name-only", tag, "--", ...paths, ...UNSHIPPED)
      .split("\n")
      .filter(Boolean);

  const problems = changed(SHARED).map(
    (file) => `${file} changed since ${tag}`,
  );
  const modules = plan.packages.filter((one) => !LIBRARIES.includes(one));
  let declares = false;
  for (const directory of modules) {
    const file = `${directory}/crosstive-module.json`;
    let before;
    try {
      before = JSON.parse(git("show", `${tag}:${file}`));
    } catch {
      before = {};
    }
    if (before.status !== "implemented") {
      problems.push(
        `${directory} is new since ${tag}, so its CLI has no such module`,
      );
    }
    declares ||= changed([file]).length > 0;
  }
  if (declares) {
    problems.push(
      ...changed(DECLARATION_READERS).map(
        (file) =>
          `${file} changed since ${tag}, and so did a crosstive-module.json, which it reads`,
      ),
    );
  }
  return problems;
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

  const version = plan.release.changed ? plan.release.to : null;
  // The packages of the release; in a whole one a draft too, so the tree
  // keeps one version.
  if (version) {
    const state = readState(root);
    const moving = state.packages.filter(
      (one) => !plan.alone || plan.packages.includes(one.directory),
    );
    const names = moving.map((one) => one.name);
    for (const { directory } of moving) {
      setJson(`${directory}/package.json`, (manifest) => {
        manifest.version = version;
        manifest.peerDependencies[RUNTIME_PACKAGE] = plan.runtime;
        for (const name of Object.keys(manifest.peerDependencies)) {
          if (names.includes(name)) manifest.peerDependencies[name] = version;
        }
      });
    }
  }
  if (plan.alone) return;

  const moved = Object.fromEntries(
    [
      ["spec", plan.spec],
      ["crosstive", plan.release],
    ]
      .filter(([, change]) => change.changed)
      .map(([key, change]) => [key, change.to]),
  );
  setJson(MIRROR_FILE, (mirror) => Object.assign(mirror, moved));

  for (const [key, to] of Object.entries(moved)) {
    for (const manifest of MIRRORED[key]) {
      edit(manifest, (text) => WRITERS[path.extname(manifest)](text, to));
    }
  }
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
    const problems = aloneProblems(plan);
    if (problems.length > 0) {
      throw new Error(
        `These packages cannot be released without the runtime:\n- ${problems.join("\n- ")}\nRelease everything with --bump, or start from the tag ${releaseTag(plan.runtime)}.`,
      );
    }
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
