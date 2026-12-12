#!/usr/bin/env node

// Enforces the compatibility rule in knowledge/internal/02-architecture.md:
// published module APIs stay compatible through patch and minor releases, so
// a spec change since the last stable release needs a matching version bump.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

/** Holds `minimumStableRelease`: the git tag of the last stable release. */
export const COMPATIBILITY_FILE = "specs/module-spec/compatibility.json";

/** The IR shape this audit reads; `IR_VERSION` in crates/crosstive-ir. */
const IR_VERSION = 1;

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/u;
const VERSION_PARTS = Object.freeze(["major", "minor", "patch"]);

// A git hook exports these; without them `root` alone picks the repository.
const REPOSITORY_VARIABLES = Object.freeze([
  "GIT_COMMON_DIR",
  "GIT_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_WORK_TREE",
]);

const breaking = (message) => ({ level: "breaking", message });
const minor = (message) => ({ level: "minor", message });

/** A type as a spec author reads it: `option<string>`, `list<record Profile>`. */
export function formatType(type) {
  if (type.of) return `${type.kind}<${formatType(type.of)}>`;
  return type.name ? `${type.kind} ${type.name}` : type.kind;
}

const formatField = (field) => `${field.name}: ${formatType(field.type)}`;

/** Pairs named items across two lists: what left, what arrived, what stayed. */
function pairByName(before = [], after = []) {
  const beforeNames = new Set(before.map((item) => item.name));
  const afterByName = new Map(after.map((item) => [item.name, item]));

  return {
    removed: before.filter((item) => !afterByName.has(item.name)),
    added: after.filter((item) => !beforeNames.has(item.name)),
    kept: before
      .filter((item) => afterByName.has(item.name))
      .map((item) => [item, afterByName.get(item.name)]),
  };
}

/**
 * Records and enums a caller builds to call the module: every one reachable
 * from a member parameter, named as `formatType` names them.
 */
function findInputTypes(ir) {
  const fieldsOf = {
    record: new Map(ir.records.map((one) => [one.name, one.fields])),
    enum: new Map(
      ir.enums.map((one) => [
        one.name,
        one.variants.flatMap((variant) => variant.fields ?? []),
      ]),
    ),
  };
  const reached = new Set();

  const visit = (type) => {
    if (type.of) return visit(type.of);
    if (!(type.kind in fieldsOf) || reached.has(formatType(type))) return;

    reached.add(formatType(type));
    for (const field of fieldsOf[type.kind].get(type.name) ?? []) {
      visit(field.type);
    }
  };
  for (const member of ir.members) {
    for (const parameter of member.params) visit(parameter.type);
  }

  return reached;
}

/** Field changes in one record or variant; `isInput` means callers build it. */
function classifyFields(owner, before, after, isInput) {
  const { removed, added, kept } = pairByName(before, after);

  return [
    ...removed.map((field) =>
      breaking(`${owner} field \`${field.name}\` removed`),
    ),
    ...kept
      .filter(([was, now]) => !isDeepStrictEqual(was.type, now.type))
      .map(([was, now]) =>
        breaking(
          `${owner} field \`${was.name}\` type changed from \`${formatType(was.type)}\` to \`${formatType(now.type)}\``,
        ),
      ),
    ...added.map((field) =>
      isInput
        ? breaking(
            `${owner} field \`${formatField(field)}\` added to a type callers pass in, so they must now supply it`,
          )
        : minor(`${owner} field \`${formatField(field)}\` added`),
    ),
  ];
}

/** Parameters are positional: a rename alone changes nothing for a caller. */
function classifyParameters(owner, before, after) {
  const names = (parameters) => parameters.map((one) => one.name);
  // The same names in another order is a reorder even when every position
  // keeps its type, which is the one swap a positional comparison misses.
  if (
    !isDeepStrictEqual(names(before), names(after)) &&
    isDeepStrictEqual(names(before).sort(), names(after).sort())
  ) {
    return [
      breaking(
        `${owner} parameters reordered from \`(${names(before).join(", ")})\` to \`(${names(after).join(", ")})\``,
      ),
    ];
  }

  const changes = [];
  for (let index = 0; index < Math.max(before.length, after.length); index++) {
    const was = before[index];
    const now = after[index];
    const position = `${owner} parameter ${index + 1}`;

    if (!was) {
      changes.push(breaking(`${position} \`${formatField(now)}\` added`));
    } else if (!now) {
      changes.push(breaking(`${position} \`${formatField(was)}\` removed`));
    } else if (!isDeepStrictEqual(was.type, now.type)) {
      changes.push(
        breaking(
          `${position} type changed from \`${formatField(was)}\` to \`${formatField(now)}\``,
        ),
      );
    }
  }
  return changes;
}

function classifyMember(baseline, current, was, now) {
  const owner = `member \`${was.name}\``;
  const result = now.kind === "event" ? "payload type" : "return type";
  const changes = [];

  if (was.kind !== now.kind) {
    changes.push(
      breaking(`${owner} kind changed from \`${was.kind}\` to \`${now.kind}\``),
    );
  }
  changes.push(...classifyParameters(owner, was.params, now.params));
  if (!isDeepStrictEqual(was.returns, now.returns)) {
    changes.push(
      breaking(
        `${owner} ${result} changed from \`${formatType(was.returns)}\` to \`${formatType(now.returns)}\``,
      ),
    );
  }
  if (was.error !== now.error) {
    changes.push(
      breaking(
        `${owner} error type changed from \`${was.error ?? "none"}\` to \`${now.error ?? "none"}\``,
      ),
    );
  }

  // A platform the module itself gained or lost is reported once, there.
  const ranOn = was.platforms ?? baseline.platforms;
  const runsOn = now.platforms ?? current.platforms;
  for (const platform of ranOn) {
    if (!runsOn.includes(platform) && current.platforms.includes(platform)) {
      changes.push(breaking(`${owner} no longer runs on \`${platform}\``));
    }
  }
  for (const platform of runsOn) {
    if (!ranOn.includes(platform) && baseline.platforms.includes(platform)) {
      changes.push(minor(`${owner} now also runs on \`${platform}\``));
    }
  }

  return changes;
}

/** `kind` is `enum` or `error`; an error is never built by a caller. */
function classifyEnums(kind, before, after, inputTypes) {
  const { removed, added, kept } = pairByName(before, after);
  const changes = [
    ...removed.map((one) => breaking(`${kind} \`${one.name}\` removed`)),
    ...added.map((one) => minor(`${kind} \`${one.name}\` added`)),
  ];

  for (const [was, now] of kept) {
    const owner = `${kind} \`${was.name}\``;
    const variants = pairByName(was.variants, now.variants);

    changes.push(
      ...variants.removed.map((variant) =>
        breaking(`${owner} variant \`${variant.name}\` removed`),
      ),
      ...variants.added.map((variant) =>
        minor(`${owner} variant \`${variant.name}\` added`),
      ),
      ...variants.kept.flatMap(([variantWas, variantNow]) =>
        classifyFields(
          `${owner} variant \`${variantWas.name}\``,
          variantWas.fields,
          variantNow.fields,
          inputTypes.has(`${kind} ${was.name}`),
        ),
      ),
    );
  }
  return changes;
}

/**
 * Every caller-visible difference between two IR snapshots of one module, as
 * `{ level: "breaking" | "minor", message }`. Docs, `requires`, and the
 * module's implementation `kind` are not part of the contract.
 */
export function classifyChanges(baseline, current) {
  const changes = [];

  if (baseline.name !== current.name) {
    changes.push(
      breaking(
        `module renamed from \`${baseline.name}\` to \`${current.name}\``,
      ),
    );
  }
  for (const platform of baseline.platforms) {
    if (!current.platforms.includes(platform)) {
      changes.push(breaking(`module platform \`${platform}\` removed`));
    }
  }
  for (const platform of current.platforms) {
    if (!baseline.platforms.includes(platform)) {
      changes.push(minor(`module platform \`${platform}\` added`));
    }
  }

  const members = pairByName(baseline.members, current.members);
  changes.push(
    ...members.removed.map((one) => breaking(`member \`${one.name}\` removed`)),
    ...members.kept.flatMap(([was, now]) =>
      classifyMember(baseline, current, was, now),
    ),
    ...members.added.map((one) => minor(`member \`${one.name}\` added`)),
  );

  // Only callers that already build a type can miss its new field, so input
  // reachability is read from the baseline.
  const inputTypes = findInputTypes(baseline);
  const records = pairByName(baseline.records, current.records);
  changes.push(
    ...records.removed.map((one) => breaking(`record \`${one.name}\` removed`)),
    ...records.added.map((one) => minor(`record \`${one.name}\` added`)),
    ...records.kept.flatMap(([was, now]) =>
      classifyFields(
        `record \`${was.name}\``,
        was.fields,
        now.fields,
        inputTypes.has(`record ${was.name}`),
      ),
    ),
    ...classifyEnums("enum", baseline.enums, current.enums, inputTypes),
    ...classifyEnums("error", baseline.errors, current.errors, new Set()),
  );

  return changes;
}

/** The strongest level in `changes`, or null when nothing changed. */
export function requiredBump(changes) {
  if (changes.some((change) => change.level === "breaking")) return "breaking";
  return changes.length > 0 ? "minor" : null;
}

/** `MAJOR.MINOR.PATCH` as numbers, without any prerelease or build suffix. */
export function parseVersion(text) {
  const match = typeof text === "string" ? text.match(VERSION) : null;
  if (!match) return null;

  return Object.fromEntries(
    VERSION_PARTS.map((part, index) => [part, Number(match[index + 1])]),
  );
}

/** The smallest bump that covers `level`; before 1.0 each level drops one. */
export function smallestBump(baselineVersion, level) {
  const stable = parseVersion(baselineVersion).major > 0;
  if (level === "breaking") return stable ? "major" : "minor";
  return stable ? "minor" : "patch";
}

/** Whether the move from `baselineVersion` to `currentVersion` covers `level`. */
export function bumpSatisfies(baselineVersion, currentVersion, level) {
  if (level === null) return true;

  const before = parseVersion(baselineVersion);
  const after = parseVersion(currentVersion);
  if (!before || !after) return false;

  // The version must rise, and at a part no weaker than the level needs.
  const changed = VERSION_PARTS.find((part) => after[part] !== before[part]);
  return (
    changed !== undefined &&
    after[changed] > before[changed] &&
    VERSION_PARTS.indexOf(changed) <=
      VERSION_PARTS.indexOf(smallestBump(baselineVersion, level))
  );
}

/**
 * Findings for one module given `{ ir, version }` at the baseline and now.
 * Only the changes that set the required bump are listed: fixing the version
 * for them covers every weaker change too.
 */
export function auditModule(name, baseline, current) {
  const changes = classifyChanges(baseline.ir, current.ir);
  const level = requiredBump(changes);
  if (bumpSatisfies(baseline.version, current.version, level)) return [];

  const bump = smallestBump(baseline.version, level);
  return changes
    .filter((change) => change.level === level)
    .map(
      (change) =>
        `modules/${name}: ${level}: ${change.message}; version ${baseline.version} → ${current.version} needs a ${bump} bump.`,
    );
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function readWorkingTree(root, file) {
  const target = path.join(root, file);
  return fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
}

function listModules(root) {
  const modules = path.join(root, "modules");
  if (!fs.existsSync(modules)) return [];

  return fs
    .readdirSync(modules, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        fs.existsSync(path.join(modules, entry.name, "spec.ir.json")),
    )
    .map((entry) => entry.name);
}

function git(root, ...args) {
  const env = { ...process.env };
  for (const name of REPOSITORY_VARIABLES) delete env[name];

  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** The modules and files committed at `ref`, or null when it is no commit. */
function openBaseline(root, ref) {
  try {
    git(root, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  } catch (error) {
    // Only git answering "no" means the ref is unknown; a missing git is not.
    if (typeof error.status !== "number") throw error;
    return null;
  }

  const files = new Set(
    git(
      root,
      "ls-tree",
      "-r",
      "-z",
      "--name-only",
      "--full-tree",
      ref,
      "--",
      "modules",
    ).split("\0"),
  );
  return {
    modules: [...files].flatMap(
      (file) => file.match(/^modules\/([^/]+)\/spec\.ir\.json$/u)?.[1] ?? [],
    ),
    read: (file) =>
      files.has(file) ? git(root, "show", `${ref}:${file}`) : null,
  };
}

/**
 * One module's `{ ir, version }` as `read` sees it, or null when that tree has
 * no such module. Anything that stops a comparison lands in `problems`.
 */
function readModule(read, name, where, problems) {
  const irText = read(`modules/${name}/spec.ir.json`);
  if (irText === null) return null;

  const ir = parseJson(irText);
  if (ir?.irVersion !== IR_VERSION) {
    problems.push(
      `modules/${name}: spec.ir.json in ${where} is not IR version ${IR_VERSION}; regenerate it with \`bun run generate\`, or teach scripts/audit-spec-semver.mjs the new IR shape`,
    );
  }

  const manifestText = read(`modules/${name}/package.json`);
  const version = parseJson(manifestText ?? "")?.version;
  if (manifestText === null) {
    problems.push(
      `modules/${name}: package.json is missing in ${where}, so there is no version to compare`,
    );
  } else if (parseVersion(version) === null) {
    problems.push(
      `modules/${name}: package.json in ${where} needs a MAJOR.MINOR.PATCH \`version\`, found ${JSON.stringify(version) ?? "none"}`,
    );
  }

  return { ir, version };
}

/**
 * Compares every module with the release `minimumStableRelease` names.
 * `ref` is null while there is no stable release, and then nothing is checked.
 */
export function auditSpecSemver(root = repositoryRoot) {
  const compatibility = parseJson(
    readWorkingTree(root, COMPATIBILITY_FILE) ?? "",
  );
  const ref = compatibility?.minimumStableRelease;
  if (ref === null) return { ref, compared: 0, findings: [] };

  // A leading dash would reach git as an option.
  if (typeof ref !== "string" || ref === "" || ref.startsWith("-")) {
    return {
      ref: null,
      compared: 0,
      findings: [
        `${COMPATIBILITY_FILE} must be JSON whose \`minimumStableRelease\` is null before the first stable release, then the git tag of the last one`,
      ],
    };
  }

  const baseline = openBaseline(root, ref);
  if (baseline === null) {
    return {
      ref,
      compared: 0,
      findings: [
        `${COMPATIBILITY_FILE} names \`${ref}\`, which is not a commit in this repository; run \`git fetch --tags\` or correct \`minimumStableRelease\``,
      ],
    };
  }

  const findings = [];
  let compared = 0;
  for (const name of [
    ...new Set([...baseline.modules, ...listModules(root)]),
  ].sort()) {
    const problems = [];
    const before = readModule(baseline.read, name, `\`${ref}\``, problems);
    // A module the baseline does not have is new: nothing to break yet.
    if (before === null) continue;
    compared += 1;

    const after = readModule(
      (file) => readWorkingTree(root, file),
      name,
      "the working tree",
      problems,
    );
    if (after === null) {
      findings.push(
        `modules/${name}: breaking: module removed since \`${ref}\`; it has no version left to bump, so restore it or move \`minimumStableRelease\` to a release without it.`,
      );
    } else if (problems.length > 0) {
      findings.push(...problems);
    } else {
      findings.push(...auditModule(name, before, after));
    }
  }

  return { ref, compared, findings };
}

/** Prints the audit and returns the process exit code. */
export function main(root = repositoryRoot, output = console) {
  const { ref, compared, findings } = auditSpecSemver(root);

  if (findings.length > 0) {
    for (const finding of findings) output.error(finding);
    output.error(
      `Spec semver audit failed: ${findings.length} finding${findings.length === 1 ? "" : "s"}.`,
    );
    return 1;
  }

  output.log(
    ref === null
      ? `Spec semver audit: no stable baseline yet (\`minimumStableRelease\` is null in ${COMPATIBILITY_FILE}); nothing to compare.`
      : `Spec semver audit: clean; ${compared} module${compared === 1 ? "" : "s"} compared with \`${ref}\`.`,
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  process.exitCode = main();
}
