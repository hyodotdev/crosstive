#!/usr/bin/env node

// Enforces the Directory Ownership Guardrail in
// knowledge/internal/02-architecture.md: a known set of root entries, one
// owner per surface, and repository trees that match the filesystem.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

/** The name every repository tree in this project is rooted at. */
const REPOSITORY_ROOT = "crosstive";

const BRANCH = /^([\s│]*)(?:├──|└──)\s+(.+)$/u;
const COMMENT_ROW = /^[\s│]*#/u;
const ELIDED = /^(\.\.\.|…)$/u;
const PLACEHOLDER = /^<.+>$/u;
const DRAWS_A_BRANCH = /[├└]/u;

/** Every file carrying a repository tree that agents read as the map. */
export const DOCUMENTED_TREES = Object.freeze([
  "AGENTS.md",
  "knowledge/internal/02-architecture.md",
]);

/** Root directories with a canonical owner. A new one is documented first. */
export const ROOT_DIRECTORIES = Object.freeze([
  // Codex and Claude Code read the plugin marketplace from these two.
  ".agents",
  ".claude",
  ".claude-plugin",
  ".codex",
  ".cursor",
  ".gemini",
  ".github",
  ".husky",
  ".vscode",
  "apps",
  "crates",
  "knowledge",
  "modules",
  "packages",
  "plugins",
  "scripts",
  "specs",
]);

export const ROOT_FILES = Object.freeze([
  ".editorconfig",
  ".gitattributes",
  ".gitignore",
  ".markdownlint.json",
  ".swift-format",
  "AGENTS.md",
  "CHANGELOG.md",
  "CLAUDE.md",
  "CODE_OF_CONDUCT.md",
  "CONTRIBUTING.md",
  "Cargo.lock",
  "Cargo.toml",
  "GEMINI.md",
  "LICENSE",
  "README.md",
  "SECURITY.md",
  "bun.lock",
  "crosstive-versions.json",
  "examples-versions.jsonc",
  "package.json",
  "rust-toolchain.toml",
]);

// Local state and build output that git ignores.
const IGNORED_ROOT_ENTRIES = Object.freeze([
  ".DS_Store",
  ".git",
  "node_modules",
  "target",
]);

/** Containers whose children own one surface each. */
export const canonicalContainers = Object.freeze([
  "apps",
  "crates",
  "modules",
  "packages",
  "plugins",
  "specs",
]);

/**
 * The only workflows: the docs deploy (ADR 0013) and the npm release (ADR
 * 0023). A pipeline file at the root is already an unknown root file.
 */
export const WORKFLOWS = Object.freeze(["docs.yml", "release.yml"]);
const LOCAL_ACTIONS = ".github/actions";

/** Containers that accept only these children. */
export const CONTAINER_CHILDREN = Object.freeze({
  apps: ["example", "ui"],
  specs: ["module-spec"],
});

/** Root names that restate a surface an existing owner already holds. */
export const LEGACY_ROOTS = Object.freeze({
  cli: "crates/crosstive-cli",
  docs: "packages/docs",
  example: "apps/example",
  examples: "apps/example",
  gql: "specs/module-spec",
  libraries: "modules",
});

// Documented before it exists. Remove an entry when its directory lands.
export const PLANNED_PATHS = Object.freeze([]);

function isDirectory(target) {
  return fs.existsSync(target) && fs.statSync(target).isDirectory();
}

function childDirectories(directory) {
  if (!isDirectory(directory)) return [];

  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name !== "node_modules" &&
        !entry.name.startsWith("."),
    )
    .map((entry) => entry.name)
    .sort();
}

/** Root directories this audit holds to the guardrail. */
export function listRootDirectories(root = repositoryRoot) {
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() && !IGNORED_ROOT_ENTRIES.includes(entry.name),
    )
    .map((entry) => entry.name)
    .sort();
}

function findRootEntryViolations(root) {
  const violations = [];

  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (IGNORED_ROOT_ENTRIES.includes(entry.name)) continue;

    if (entry.isDirectory()) {
      if (ROOT_DIRECTORIES.includes(entry.name)) continue;

      const owner =
        LEGACY_ROOTS[entry.name] ??
        canonicalContainers
          .map((container) => path.posix.join(container, entry.name))
          .find((candidate) => isDirectory(path.join(root, candidate)));
      violations.push(
        owner
          ? `remove duplicate root ${entry.name}/; use ${owner}/ instead`
          : `unknown root directory ${entry.name}/; extend an existing owner, or document a new one in knowledge/internal/02-architecture.md and ROOT_DIRECTORIES`,
      );
    } else if (!ROOT_FILES.includes(entry.name)) {
      violations.push(
        `unknown root file ${entry.name}; move it under its owner or add it to ROOT_FILES`,
      );
    }
  }

  return violations.sort();
}

function findContainerViolations(root) {
  const violations = [];

  for (const [container, allowed] of Object.entries(CONTAINER_CHILDREN)) {
    for (const child of childDirectories(path.join(root, container))) {
      if (!allowed.includes(child)) {
        violations.push(
          `unknown directory ${container}/${child}/; declare it in CONTAINER_CHILDREN or move it`,
        );
      }
    }
  }

  const workflows = path.join(root, ".github/workflows");
  for (const name of isDirectory(workflows) ? fs.readdirSync(workflows) : []) {
    if (!WORKFLOWS.includes(name)) {
      violations.push(
        `remove .github/workflows/${name}; the only workflows are ${WORKFLOWS.join(" and ")}`,
      );
    }
  }
  if (fs.existsSync(path.join(root, LOCAL_ACTIONS))) {
    violations.push(
      `remove ${LOCAL_ACTIONS}; the only workflows are ${WORKFLOWS.join(" and ")}`,
    );
  }

  return violations;
}

/**
 * The names one tree row lists. `CLAUDE.md -> AGENTS.md` names the link only,
 * and a row may list siblings (`.claude/ .codex/`, `README.md, LICENSE (MIT)`).
 */
function namesOnRow(text) {
  const [entries] = text.split(/\s+#/u);
  const [beforeArrow] = entries.split(/\s+->\s+/u);

  return beforeArrow
    .split(/[\s,]+/u)
    .filter((token) => token !== "" && !/^\(.*\)$/u.test(token))
    .map((token) => token.replace(/\/$/u, ""));
}

/**
 * Paths a markdown file's repository trees claim exist, or null when the file
 * draws no readable repository tree.
 *
 * Depth comes from the indent before the branch character, so a nested entry
 * is resolved against its parent rather than read as a top-level name.
 */
export function findDocumentedTreePaths(markdown) {
  const blocks = [];
  let fence = null;
  let block = [];
  for (const raw of markdown.replace(/^﻿/u, "").split(/\r?\n/u)) {
    const line = raw.replace(/\t/gu, "    ");
    const marker = line.match(/^ {0,3}(`{3,})(.*)$/u);
    if (marker && fence === null && !marker[2].includes("`")) {
      fence = marker[1];
      block = [];
      continue;
    }
    if (
      marker &&
      fence !== null &&
      marker[1].length >= fence.length &&
      marker[2].trim() === ""
    ) {
      blocks.push(block);
      fence = null;
      continue;
    }
    if (fence !== null) block.push(line);
  }

  // Every repository tree in the file is a claim about the filesystem, so
  // check them all: reading only the first lets a stray tree stand in for it.
  const paths = [];
  let readable = false;
  for (const lines of blocks) {
    if (rootOf(lines) !== REPOSITORY_ROOT) continue;
    const parsed = parseTreeBlock(lines);
    // A block that claims to draw the repository and cannot be read is the
    // silent pass this function exists to prevent.
    if (parsed === null) return null;
    // `crates/crosstive` may draw its own tree rooted at `crosstive/`, so the
    // name alone is not enough; a repository tree also names a container.
    if (
      !parsed.some((entry) => canonicalContainers.includes(entry.split("/")[0]))
    ) {
      continue;
    }
    readable = true;
    for (const entry of parsed) if (!paths.includes(entry)) paths.push(entry);
  }
  return readable ? paths : null;
}

/**
 * The name a block's tree is rooted at: the last line written before its first
 * branch, so a comment above the tree does not hide it.
 */
function rootOf(lines) {
  const before = [];
  for (const line of lines) {
    if (DRAWS_A_BRANCH.test(line)) break;
    // A trunk-only spacer row and an in-fence comment name nothing.
    if (/^[\s│]*$/u.test(line) || COMMENT_ROW.test(line)) continue;
    before.push(line);
  }
  return before.at(-1)?.replace(/#.*$/u, "").trim().replace(/\/$/u, "");
}

/**
 * Paths in one fenced block, or null when its indentation does not describe a
 * tree. Every document here steps by four columns, so depth rounds to that: a
 * hand-drawn tree that slips a column is still readable.
 */
function parseTreeBlock(lines) {
  const written = lines.filter((one) => one.trim() !== "");
  const base = Math.min(
    ...written.map((one) => one.length - one.trimStart().length),
    Infinity,
  );
  const paths = [];
  const parents = [];
  for (const line of written.map((one) =>
    one.slice(Number.isFinite(base) ? base : 0),
  )) {
    const branch = line.match(BRANCH);
    if (!branch) {
      // A row drawn with glyphs this cannot read is not a row without a claim.
      if (DRAWS_A_BRANCH.test(line)) return null;
      continue;
    }
    const names = namesOnRow(branch[2]);
    // An entry that names nothing, or names its way out of the tree, resolves
    // to a path that exists whatever the tree meant.
    if (
      names.length === 0 ||
      names.some(
        (name) =>
          path.posix.isAbsolute(name) ||
          path.win32.isAbsolute(name) ||
          name
            .split(/[\\/]/u)
            .some((segment) => segment === "." || segment === ".."),
      )
    ) {
      return null;
    }
    // Any indent at all is a child, however compactly the trunk is drawn.
    const indent = branch[1].length;
    const depth = indent === 0 ? 0 : Math.max(1, Math.round(indent / 4));
    if (depth > parents.length) return null;
    parents.length = depth;
    // A row of siblings cannot parent the rows under it.
    if (names.length === 1) parents[depth] = names[0];

    for (const name of names) {
      // `...` and `<name>` stand in for entries the tree does not name, so
      // they claim no path, and neither does anything drawn under them.
      const chain = [...parents.slice(0, depth), name];
      if (chain.some((one) => ELIDED.test(one) || PLACEHOLDER.test(one))) {
        continue;
      }
      paths.push(chain.join("/"));
    }
  }
  return paths.length > 0 ? paths : null;
}

function findDocumentedTreeViolations(root, requireDocumentedTrees) {
  const violations = [];
  const registered = DOCUMENTED_TREES.filter((one) =>
    fs.existsSync(path.join(root, one)),
  );

  // Deleting or renaming a registered map would otherwise remove its
  // enforcement without a word. A fixture that carries none of them is not
  // this repository, so it is not drift unless the caller says it is.
  if (registered.length > 0 || requireDocumentedTrees) {
    for (const documentPath of DOCUMENTED_TREES) {
      if (!registered.includes(documentPath)) {
        violations.push(
          `${documentPath} is registered as a documented tree but does not exist`,
        );
      }
    }
  }

  // Tool directories (.claude, .husky, ...) are held by ROOT_DIRECTORIES; the
  // maps draw the project surfaces.
  const actualRoots = listRootDirectories(root).filter(
    (name) => !name.startsWith("."),
  );
  for (const documentPath of registered) {
    const documented = findDocumentedTreePaths(
      fs.readFileSync(path.join(root, documentPath), "utf8"),
    );
    if (documented === null) {
      // Returning an empty list here would pass silently, which is the one
      // outcome this check must never have.
      violations.push(`${documentPath} has no readable structure diagram`);
      continue;
    }
    for (const entry of documented) {
      if (
        !PLANNED_PATHS.includes(entry) &&
        !fs.existsSync(path.join(root, entry))
      ) {
        violations.push(
          `${documentPath} documents ${entry}, which does not exist`,
        );
      }
    }
    for (const directory of actualRoots) {
      if (!documented.includes(directory)) {
        violations.push(
          `${documentPath} does not document root directory ${directory}/`,
        );
      }
    }
  }

  for (const planned of PLANNED_PATHS) {
    if (fs.existsSync(path.join(root, planned))) {
      violations.push(`${planned} exists; remove it from PLANNED_PATHS`);
    }
  }

  return violations;
}

export function auditRepositoryLayout(
  root = repositoryRoot,
  { requireDocumentedTrees = false } = {},
) {
  return [
    ...findRootEntryViolations(root),
    ...findContainerViolations(root),
    ...findDocumentedTreeViolations(root, requireDocumentedTrees),
  ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const errors = auditRepositoryLayout(repositoryRoot, {
    requireDocumentedTrees: true,
  });

  if (errors.length === 0) {
    console.log("Repository layout audit: clean.");
  } else {
    console.error("Repository layout audit failed:");
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exitCode = 1;
  }
}
