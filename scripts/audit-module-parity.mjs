#!/usr/bin/env node

// Enforces the Module Parity Checklist in knowledge/internal/04-modules.md:
// every member in a module's IR is wired through every layer, so no API is
// declared in the types with nothing behind it.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { facadeName, memberName } from "../packages/docs/lib/platforms.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

/** The sample apps, which the documentation's playground lists too. */
const SAMPLES = "apps/example/src/samples/samples.json";

/** Values of `status` in `crosstive-module.json`. */
export const STATUSES = Object.freeze(["spec", "implemented"]);

/** A platform id, and where its implementation lives. */
const PLATFORMS = Object.freeze([
  {
    id: "ios",
    // One Swift implementation serves iOS and tvOS.
    serves: ["ios", "tvos"],
    directory: "ios",
    extension: ".swift",
    declares: (name) => new RegExp(`\\bfunc ${name}\\(`, "u"),
    stub: /\bfatalError\(/u,
  },
  {
    id: "android",
    serves: ["android"],
    directory: "android",
    extension: ".kt",
    declares: (name) => new RegExp(`\\bfun ${name}\\(`, "u"),
    stub: /\bTODO\(|NotImplementedError/u,
  },
  {
    id: "web",
    serves: ["web"],
    directory: "web",
    extension: ".ts",
    // An exported function or const, named as the facade calls it: `onX` for an event.
    declares: (_, facade) =>
      new RegExp(`\\bexport (?:async )?(?:function|const) ${facade}\\b`, "u"),
    stub: /\bnot implemented\b/iu,
  },
]);

const RUST_STUB = /\b(?:todo|unimplemented)!\(/u;

/** Words with another word for the same meaning; see 01-naming-conventions.md. */
const SYNONYMS = Object.freeze([
  [/^Unsupported$/u, "Unavailable"],
  [/^(?:NotVisible|NotInFront|InBackground)$/u, "Busy"],
  [/^(?:NotAllowed|NotPermitted)$/u, "PermissionDenied"],
  [/^Invalid(?!Input$|Key$)/u, "InvalidInput"],
  [/^NoSuch/u, "NotFound"],
  [/.Unreadable$/u, "Unreadable"],
  [/^(?:Offline|Unreachable)$/u, "Network"],
  [/^SignedOut$/u, "NotSignedIn"],
  [/^Canceled$/u, "Cancelled"],
  [/^Timeout$/u, "TimedOut"],
  [/^Full$/u, "TooMany"],
  [/^(?:TooLong|TooMuch)$/u, "TooLarge"],
  [/^Io$/u, "Failed"],
]);

const TIME = /_at_ms$|(?:^|_)(?:seconds|milliseconds|duration|timeout)$/u;

/** Names in a spec that have another word in the other modules, as messages. */
export function strayWords({
  name,
  members = [],
  views = [],
  records = [],
  enums = [],
  errors = [],
}) {
  const problems = [];
  for (const type of [...enums, ...errors]) {
    for (const variant of type.variants) {
      const word = variant.name ?? variant;
      const known = SYNONYMS.find(([pattern]) => pattern.test(word));
      if (known) problems.push(`\`${type.name}.${word}\` is \`${known[1]}\``);
    }
  }
  for (const { name: error } of errors) {
    if (error !== `${name}Error`)
      problems.push(`error \`${error}\` is \`${name}Error\``);
  }
  for (const { name: one, variants } of enums) {
    const words = variants.map((variant) => variant.name ?? variant);
    if (words.includes("Granted") && !one.endsWith("Permission"))
      problems.push(`enum \`${one}\` ends in \`Permission\``);
  }
  const all = [...members, ...views.flatMap((view) => view.members)];
  for (const member of all) {
    if (/^(?!is_)(?:.*_)?(?:available|supported)$/u.test(member.name))
      problems.push(`member \`${member.name}\` starts with \`is_\``);
  }
  const values = [
    ...records.flatMap((record) =>
      record.fields.map((field) => `${record.name}.${field.name}`),
    ),
    ...all.flatMap((member) =>
      (member.params ?? []).map((param) => `${member.name}.${param.name}`),
    ),
  ];
  for (const value of values.filter((value) => TIME.test(value.split(".")[1])))
    problems.push(
      `\`${value}\` is a moment that ends in \`_at\` or a length in \`_ms\``,
    );
  return problems;
}

/** Text of every file under `directory` with one of `extensions`, joined. */
function readSources(directory, extensions) {
  if (!fs.existsSync(directory)) return "";
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        extensions.includes(path.extname(entry.name)) &&
        !entry.parentPath.split(path.sep).includes("dist"),
    )
    .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name)))
    .join("\n");
}

function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

/**
 * Whether the docs page at `file` shows the generated API reference of the
 * module directory `name`: `generated: api <name>` in its front matter.
 */
function generatesReference(file, name) {
  if (!fs.existsSync(file)) return false;
  const frontMatter = fs.readFileSync(file, "utf8").split("\n---")[0];
  return new RegExp(`^generated:.*\\bapi ${name}(?:,|$)`, "mu").test(
    frontMatter,
  );
}

/**
 * The `codegenConfig` the generated build files expect; see ADR 0009. A module
 * whose views an Apple platform draws also names their container.
 */
function expectedCodegenConfig({ name, platforms = [], views = [] }) {
  const draws = (view) =>
    ["ios", "tvos"].some(
      (id) =>
        platforms.includes(id) && (view.platforms ?? platforms).includes(id),
    );
  const container = views.some(draws);
  return {
    name: `Crosstive${name}Spec`,
    type: container ? "all" : "modules",
    jsSrcsDir: "src",
    ios: {
      modulesProvider: { [`Crosstive${name}`]: `Crosstive${name}Provider` },
      ...(container && {
        componentProvider: {
          [`Crosstive${name}View`]: `Crosstive${name}ViewComponentView`,
        },
      }),
    },
  };
}

/** `MediaLibrary` as its suite file names it: `media-library`. */
function kebab(name) {
  return name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "-").toLowerCase();
}

/**
 * What a module's npm package must ship for an app to build it: the
 * generated bindings, the implementation, and what the CLI reads.
 */
export function expectedFiles(kind, platforms = ["android", "ios", "web"]) {
  const directories = PLATFORMS.filter(({ serves }) =>
    serves.some((id) => platforms.includes(id)),
  ).map(({ directory }) => directory);
  return [
    "src",
    "types",
    "generated",
    ...(kind === "rust" ? ["rust/dist"] : directories),
    "*.podspec",
    "Package.swift",
    "react-native.config.js",
    "spec.ir.json",
    "crosstive-module.json",
  ];
}

/**
 * Layers missing for one module, as messages. `layers` holds the text each
 * layer is searched in.
 */
function missingLayers(ir, layers) {
  const missing = [];
  const need = (found, member, layer) => {
    if (!found) missing.push(`\`${member}\` has no ${layer}`);
  };

  for (const member of ir.members) {
    const name = memberName(member.name);
    const facade = facadeName(member);

    if (ir.kind === "rust") {
      const declared = new RegExp(`\\bfn ${member.name}\\(`, "u");
      need(
        declared.test(layers.rust),
        name,
        "Rust implementation in rust/src/",
      );
      const called = new RegExp(`\\.${member.name}\\(`, "u");
      need(called.test(layers.rustTests), name, "Rust test in rust/tests/");
    } else {
      for (const platform of PLATFORMS) {
        const targets = platform.serves.some(
          (id) =>
            ir.platforms.includes(id) &&
            (member.platforms ?? ir.platforms).includes(id),
        );
        const declared = platform
          .declares(name, facade)
          .test(layers[platform.id]);
        if (targets) {
          need(declared, name, `implementation in ${platform.directory}/`);
        } else if (declared) {
          missing.push(
            `\`${name}\` is implemented in ${platform.directory}/, a platform its spec excludes`,
          );
        }
      }
    }

    // `query<Row>(` is a member whose rows the caller types.
    const exported = new RegExp(`\\b${facade}(?:<.+>)?\\(`, "u");
    need(exported.test(layers.facade), name, "export in src/index.ts");
    const step = member.kind === "event" ? "event" : "call";
    need(
      layers.conformance.some((entry) => entry[step] === name),
      name,
      "conformance case",
    );
  }
  // A module of views only has no member a suite could call.
  if (ir.members.length > 0) {
    need(layers.example, ir.name, "conformance run in apps/example");
  }
  for (const view of ir.views ?? []) {
    need(
      layers.exampleDraws(view.name),
      view.name,
      "view check in apps/example",
    );
  }
  need(layers.sample, ir.name, `sample in ${SAMPLES}`);
  need(layers.docsPage, ir.name, `docs page ${layers.docsPath}`);
  return missing;
}

/** Problems of the module at `directory`, relative to the repository `root`. */
export function auditModule(root, directory) {
  const moduleRoot = path.join(root, directory);
  const problems = [];
  const report = (message) => problems.push(`${directory}: ${message}`);

  const ir = readJson(path.join(moduleRoot, "spec.ir.json"));
  if (!ir) {
    report("spec.ir.json is missing; run `bun run generate`");
    return { problems, status: null };
  }
  const status = readJson(
    path.join(moduleRoot, "crosstive-module.json"),
  )?.status;
  if (!STATUSES.includes(status)) {
    report(
      `crosstive-module.json must set "status" to one of: ${STATUSES.join(", ")}`,
    );
    return { problems, status: null };
  }

  strayWords(ir).forEach(report);

  const name = path.basename(directory);
  const docsPath = `packages/docs/content/modules/${name}.md`;
  const suite = readJson(
    path.join(root, "packages/conformance/suites", `${kebab(ir.name)}.json`),
  );
  const example = readSources(path.join(root, "apps/example/src"), [
    ".ts",
    ".tsx",
  ]);
  const layers = {
    rust: readSources(path.join(moduleRoot, "rust/src"), [".rs"]),
    rustTests: readSources(path.join(moduleRoot, "rust/tests"), [".rs"]),
    facade: readSources(path.join(moduleRoot, "src"), [".ts"]),
    docsPath,
    docsPage: generatesReference(path.join(root, docsPath), name),
    conformance: (suite?.cases ?? []).flatMap((test) => test.steps),
    example: new RegExp(
      `runSuite\\(\\s*suites\\.${ir.name},\\s*${ir.name},`,
      "u",
    ).test(example),
    sample: (readJson(path.join(root, SAMPLES)) ?? []).some(({ modules }) =>
      modules.includes(name),
    ),
    exampleDraws: (view) => new RegExp(`<${view}\\b`, "u").test(example),
  };
  for (const platform of PLATFORMS) {
    layers[platform.id] = readSources(
      path.join(moduleRoot, platform.directory),
      [platform.extension],
    );
  }

  const missing = missingLayers(ir, layers);
  if (status === "spec") {
    if (missing.length === 0) {
      report('every layer exists; set "status" to "implemented"');
    }
    return { problems, status };
  }

  missing.forEach(report);
  const stubs = [
    [RUST_STUB, layers.rust, "rust/src/"],
    ...PLATFORMS.map((platform) => [
      platform.stub,
      layers[platform.id],
      `${platform.directory}/`,
    ]),
  ];
  for (const [stub, source, where] of stubs) {
    if (stub.test(source)) report(`${where} holds a stub that only fails`);
  }

  const manifest = readJson(path.join(moduleRoot, "package.json"));
  const expected = expectedCodegenConfig(ir);
  if (JSON.stringify(manifest?.codegenConfig) !== JSON.stringify(expected)) {
    report(
      `package.json "codegenConfig" must be ${JSON.stringify(expected)}; the app fails at start otherwise`,
    );
  }
  const unshipped = expectedFiles(ir.kind, ir.platforms).filter(
    (entry) => !manifest?.files?.includes(entry),
  );
  if (unshipped.length > 0) {
    report(
      `package.json "files" must include ${unshipped.join(", ")}; the published package cannot build without them`,
    );
  }
  return { problems, status };
}

/** Audits every module under `modules/`. */
export function auditRepository(root = repositoryRoot) {
  const modulesRoot = path.join(root, "modules");
  const directories = fs
    .readdirSync(modulesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join("modules", entry.name))
    .sort();
  return directories.map((directory) => ({
    directory,
    ...auditModule(root, directory),
  }));
}

function main() {
  const results = auditRepository();
  const problems = results.flatMap((result) => result.problems);
  if (problems.length > 0) {
    console.error("Module parity audit failed:\n");
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
    return;
  }
  for (const { directory, status } of results) {
    console.log(
      `${directory}: ${status === "spec" ? "spec only" : "implemented"}`,
    );
  }
  console.log("Module parity audit passed.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  main();
}
