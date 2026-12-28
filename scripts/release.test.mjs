import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { auditVersions } from "./audit-versions.mjs";
import {
  aloneProblems,
  applyBump,
  distTag,
  nextVersion,
  planRelease,
  publishRelease,
  readState,
  tarballName,
} from "./release.mjs";

const crate = (name, dependencies = "", publish = "publish.workspace = true") =>
  `[package]\nname = "${name}"\nversion = "1.2.3"\n${publish}\n\n[dependencies]\n${dependencies}`;

const TARGETS = [
  { name: "darwin-arm64", os: "darwin", cpu: "arm64" },
  { name: "linux-x64", os: "linux", cpu: "x64" },
];

/** A repository at 1.2.3 with two modules, one implemented. */
function repository(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-release-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    "crosstive-versions.json": { spec: "1.0.0", crosstive: "1.2.3" },
    "crates/crosstive/Cargo.toml": crate(
      "crosstive",
      'crosstive-macros = { version = "1.2.3", path = "../crosstive-macros" }\ncrosstive-runtime = { version = "1.2.3", path = "../crosstive-runtime" }\n',
      "publish = true",
    ),
    "crates/crosstive-macros/Cargo.toml": crate(
      "crosstive-macros",
      "",
      "publish = true",
    ),
    "crates/crosstive-runtime/Cargo.toml": crate(
      "crosstive-runtime",
      "",
      "publish = true",
    ),
    "crates/crosstive-cli/Cargo.toml": crate(
      "crosstive-cli",
      'crosstive-codegen = { version = "1.2.3", path = "../crosstive-codegen" }\n',
    ),
    "crates/crosstive-codegen/Cargo.toml": crate(
      "crosstive-codegen",
      'crosstive-ir = { version = "1.2.3", path = "../crosstive-ir" }\n',
    ),
    "crates/crosstive-ir/Cargo.toml": crate("crosstive-ir"),
    "packages/core/package.json": {
      name: "crosstive",
      version: "1.2.3",
      optionalDependencies: {
        "@crosstive/cli-darwin-arm64": "1.2.3",
        "@crosstive/cli-linux-x64": "1.2.3",
      },
    },
    "packages/core/CrosstiveRuntime.podspec": "s.version = '1.2.3'\n",
    "packages/router/package.json": {
      name: "@crosstive/router",
      version: "1.2.3",
      peerDependencies: { crosstive: "1.2.3" },
    },
    "packages/ui/package.json": {
      name: "@crosstive/ui",
      version: "1.2.3",
      peerDependencies: {
        "@crosstive/kv": "1.2.3",
        crosstive: "1.2.3",
        react: ">=19.0.0",
      },
    },
    "packages/cli-binaries/targets.json": TARGETS,
    "plugins/crosstive/.claude-plugin/plugin.json": { version: "1.2.3" },
    "plugins/crosstive/.codex-plugin/plugin.json": { version: "1.2.3" },
    "modules/kv/package.json": {
      name: "@crosstive/kv",
      version: "1.2.3",
      peerDependencies: { crosstive: "1.2.3" },
    },
    "modules/kv/crosstive-module.json": { status: "implemented" },
    "modules/kv/spec/Cargo.toml": crate(
      "crosstive-kv-spec",
      'crosstive = { version = "1.2.3", path = "../../../crates/crosstive" }\n',
    ),
    "modules/draft/package.json": {
      name: "@crosstive/draft",
      version: "1.2.3",
      peerDependencies: { crosstive: "1.2.3" },
    },
    "modules/draft/crosstive-module.json": { status: "spec" },
  };
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      typeof content === "string"
        ? content
        : `${JSON.stringify(content, null, 2)}\n`,
    );
  }
  return root;
}

const plan = (root, request) => planRelease(readState(root), request, root);
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8");

test("a bump moves the right part of a version", () => {
  assert.equal(nextVersion("1.2.3", "none"), null);
  assert.equal(nextVersion("1.2.3", "current"), "1.2.3");
  assert.equal(nextVersion("1.2.3", "patch"), "1.2.4");
  assert.equal(nextVersion("1.2.3", "minor"), "1.3.0");
  assert.equal(nextVersion("1.2.3", "major"), "2.0.0");
  assert.equal(nextVersion("1.2.3", "1.10.0"), "1.10.0");
  assert.equal(nextVersion("0.0.0", "0.0.1-alpha"), "0.0.1-alpha");
  assert.equal(nextVersion("0.0.1-alpha", "0.0.1-alpha.1"), "0.0.1-alpha.1");
  assert.equal(nextVersion("0.0.1-alpha.2", "0.0.1-beta"), "0.0.1-beta");
  assert.equal(nextVersion("0.0.1-alpha", "patch"), "0.0.1");
  assert.equal(nextVersion("0.1.0-alpha", "patch"), "0.1.0");
  assert.equal(nextVersion("0.1.0-alpha", "minor"), "0.1.0");
  assert.equal(nextVersion("0.1.1-alpha", "minor"), "0.2.0");
});

test("a pre-release is published under its own npm tag", () => {
  assert.equal(distTag("1.2.3"), "latest");
  assert.equal(distTag("0.0.1-alpha"), "alpha");
  assert.equal(distTag("0.0.1-beta.2"), "beta");
});

test("a bump that is not above the current version is rejected", () => {
  assert.throws(() => nextVersion("1.2.3", "1.2.3"), /not above/u);
  assert.throws(() => nextVersion("1.2.3", "1.1.9"), /not above/u);
  assert.throws(() => nextVersion("1.2.3", "1.2.3-alpha"), /not above/u);
  assert.throws(() => nextVersion("1.0.0-beta", "1.0.0-alpha"), /not above/u);
  assert.throws(() => nextVersion("1.2.3", "next"), /is not a bump/u);
});

test("with no request nothing is released", (t) => {
  const { publish, tags } = plan(repository(t), {});
  assert.deepEqual(publish, []);
  assert.deepEqual(tags, []);
});

test("a release publishes crates, modules, the libraries, CLI binaries, then crosstive, at one version", (t) => {
  const { publish, tags } = plan(repository(t), { bump: "minor" });
  assert.deepEqual(
    publish.map((item) => `${item.registry} ${item.name}@${item.version}`),
    [
      "crates.io crosstive@1.3.0",
      "crates.io crosstive-macros@1.3.0",
      "crates.io crosstive-runtime@1.3.0",
      "npm @crosstive/kv@1.3.0",
      "npm @crosstive/router@1.3.0",
      "npm @crosstive/ui@1.3.0",
      "npm @crosstive/cli-darwin-arm64@1.3.0",
      "npm @crosstive/cli-linux-x64@1.3.0",
      "npm crosstive@1.3.0",
    ],
  );
  assert.deepEqual(tags, ["v1.3.0"]);
});

test("current publishes the version already in the tree", (t) => {
  const { publish, release } = plan(repository(t), { bump: "current" });
  assert.equal(release.changed, false);
  assert.ok(publish.every((item) => item.version === "1.2.3"));
  assert.equal(publish.length, 9);
});

test("a module still at its spec is not published", (t) => {
  const { publish, packages } = plan(repository(t), { bump: "patch" });
  assert.deepEqual(packages, ["modules/kv", "packages/router", "packages/ui"]);
  assert.ok(!publish.some((item) => item.name === "@crosstive/draft"));
});

test("a crate that is not publishable stays off crates.io", (t) => {
  const root = repository(t);
  fs.writeFileSync(
    path.join(root, "crates/crosstive-macros/Cargo.toml"),
    crate("crosstive-macros"),
  );
  const { publish } = plan(root, { bump: "current" });
  assert.ok(!publish.some((item) => item.name === "crosstive-macros"));
});

test("a bump rewrites every file that states a version", (t) => {
  const root = repository(t);
  applyBump(plan(root, { spec: "minor", bump: "minor" }), root);

  assert.deepEqual(auditVersions(root), []);
  assert.deepEqual(JSON.parse(read(root, "crosstive-versions.json")), {
    spec: "1.1.0",
    crosstive: "1.3.0",
  });
  assert.match(
    read(root, "crates/crosstive/Cargo.toml"),
    /crosstive-macros = \{ version = "1\.3\.0"/u,
  );
  assert.match(
    read(root, "crates/crosstive-cli/Cargo.toml"),
    /crosstive-codegen = \{ version = "1\.3\.0"/u,
  );
  assert.match(
    read(root, "modules/kv/spec/Cargo.toml"),
    /^version = "1\.2\.3"\n[\s\S]*crosstive = \{ version = "1\.3\.0"/mu,
  );
  assert.equal(
    read(root, "packages/core/CrosstiveRuntime.podspec"),
    "s.version = '1.3.0'\n",
  );
  const core = JSON.parse(read(root, "packages/core/package.json"));
  assert.equal(core.version, "1.3.0");
  assert.deepEqual(Object.values(core.optionalDependencies), [
    "1.3.0",
    "1.3.0",
  ]);
  assert.equal(
    JSON.parse(read(root, "packages/router/package.json")).version,
    "1.3.0",
  );
  // A library follows the modules it uses, and leaves other packages alone.
  assert.deepEqual(
    JSON.parse(read(root, "packages/ui/package.json")).peerDependencies,
    { "@crosstive/kv": "1.3.0", crosstive: "1.3.0", react: ">=19.0.0" },
  );
  for (const module of ["kv", "draft"]) {
    const manifest = JSON.parse(read(root, `modules/${module}/package.json`));
    assert.equal(manifest.version, "1.3.0");
    assert.equal(manifest.peerDependencies.crosstive, "1.3.0");
  }
});

test("a spec-only bump moves only the spec version", (t) => {
  const root = repository(t);
  const before = read(root, "modules/kv/package.json");
  const { publish } = plan(root, { spec: "minor" });
  applyBump(plan(root, { spec: "minor" }), root);

  assert.deepEqual(publish, []);
  assert.deepEqual(JSON.parse(read(root, "crosstive-versions.json")), {
    spec: "1.1.0",
    crosstive: "1.2.3",
  });
  assert.equal(read(root, "modules/kv/package.json"), before);
});

/** `root` with the next module, `audio`, and all of it tagged as released. */
function released(root) {
  const audio = path.join(root, "modules/audio");
  fs.cpSync(path.join(root, "modules/kv"), audio, { recursive: true });
  const file = path.join(audio, "package.json");
  fs.writeFileSync(
    file,
    fs.readFileSync(file, "utf8").replace("@crosstive/kv", "@crosstive/audio"),
  );
  commit(root);
  git(root, "tag", "v1.2.3");
  return root;
}

const git = (root, ...args) => {
  // A git hook exports these, and they would point at this repository.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  execFileSync("git", args, { cwd: root, env, stdio: "ignore" });
};

function commit(root) {
  git(root, "init");
  git(root, "add", "--all");
  const who = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
  git(root, ...who, "-c", "core.hooksPath=/dev/null", "commit", "-m", "x");
}

const names = ({ publish }) =>
  publish.map((item) => `${item.name}@${item.version}`);

test("a module released alone moves nothing else", (t) => {
  const root = released(repository(t));
  const release = plan(root, { only: "audio" });
  assert.deepEqual(names(release), ["@crosstive/audio@1.2.4"]);
  assert.deepEqual(release.tags, ["v1.2.4"]);
  const kv = read(root, "modules/kv/package.json");
  applyBump(release, root);

  assert.deepEqual(auditVersions(root), []);
  const audio = JSON.parse(read(root, "modules/audio/package.json"));
  assert.equal(audio.version, "1.2.4");
  assert.equal(audio.peerDependencies.crosstive, "1.2.3");
  assert.equal(read(root, "modules/kv/package.json"), kv);
  assert.equal(readState(root).crosstive, "1.2.3");
  // The workflow finds the same release in the tree.
  assert.deepEqual(names(plan(root, { bump: "current" })), names(release));
  assert.deepEqual(aloneProblems(plan(root, { bump: "current" }), root), []);

  // The next release, alone or whole, is above it.
  assert.deepEqual(names(plan(root, { only: "router" })), [
    "@crosstive/router@1.2.5",
  ]);
  applyBump(plan(root, { bump: "patch" }), root);
  assert.deepEqual(auditVersions(root), []);
  assert.equal(readState(root).crosstive, "1.2.5");
  assert.equal(
    JSON.parse(read(root, "modules/audio/package.json")).version,
    "1.2.5",
  );
});

test("a library comes with the module it names", (t) => {
  const root = released(repository(t));
  const release = plan(root, { only: "@crosstive/kv" });
  assert.deepEqual(names(release), [
    "@crosstive/kv@1.2.4",
    "@crosstive/ui@1.2.4",
  ]);
  applyBump(release, root);
  assert.deepEqual(auditVersions(root), []);
});

test("a package is not released alone once what it is built on changed", (t) => {
  const root = released(repository(t));
  const change = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
    commit(root);
  };
  const problems = (only) => aloneProblems(plan(root, { only }), root);
  change("packages/core/README.md", "x");
  change("crates/crosstive-cli/src/main.rs", "x");
  assert.deepEqual(problems("audio"), []);
  change(
    "modules/audio/crosstive-module.json",
    '{ "status": "implemented", "ios": {} }',
  );
  assert.deepEqual(problems("audio"), [
    "crates/crosstive-cli/src/main.rs changed since v1.2.3, and so did a crosstive-module.json, which it reads",
  ]);
  assert.deepEqual(problems("router"), []);
  change("packages/core/src/index.ts", "x");
  assert.deepEqual(problems("router"), [
    "packages/core/src/index.ts changed since v1.2.3",
  ]);
  assert.deepEqual(aloneProblems(plan(root, { bump: "patch" }), root), []);

  change("modules/draft/crosstive-module.json", '{ "status": "implemented" }');
  assert.match(
    problems("draft").join(),
    /modules\/draft is new since v1\.2\.3/u,
  );
  git(root, "tag", "-d", "v1.2.3");
  assert.deepEqual(problems("audio"), [
    "the tag v1.2.3 is not here; run `git fetch --tags`",
  ]);
});

test("a release alone names packages there are, and no other bump", (t) => {
  const root = repository(t);
  const rejects = (request, message) =>
    assert.throws(() => plan(root, request), message);
  rejects({ only: "nope" }, /@crosstive\/nope is not a module or a library/u);
  rejects({ only: "draft" }, /@crosstive\/draft is not implemented/u);
  rejects({ only: "kv", bump: "minor" }, /leave out --bump/u);
});

test("a tarball is named as npm pack names it", () => {
  assert.equal(tarballName("crosstive", "1.0.0"), "crosstive-1.0.0.tgz");
  assert.equal(
    tarballName("@crosstive/cli-linux-x64", "1.0.0"),
    "crosstive-cli-linux-x64-1.0.0.tgz",
  );
});

/**
 * Runs `publishRelease` against tarballs that exist, recording each command.
 * The registries serve what `has` accepts, and an upload after `scans` pauses.
 * The lookups numbered in `failures`, from 1, fail as a dropped connection does.
 */
async function publish(
  t,
  request,
  { dryRun = false, has = () => false, scans = 0, failures = [] } = {},
) {
  const root = repository(t);
  const release = plan(root, request);
  const tarballs = path.join(root, "out");
  fs.mkdirSync(tarballs);
  for (const item of release.publish.filter((one) => one.registry === "npm")) {
    fs.writeFileSync(
      path.join(tarballs, tarballName(item.name, item.version)),
      "",
    );
  }
  const commands = [];
  let pauses = 0;
  let lookups = 0;
  const log = await publishRelease(
    release,
    { tarballs, dryRun },
    {
      run: (command, args) =>
        commands.push(
          [command, ...args].join(" ").replaceAll(`${tarballs}/`, ""),
        ),
      published: async (item) => {
        lookups += 1;
        if (failures.includes(lookups)) throw new TypeError("fetch failed");
        const uploading = commands.some((command) => command !== "pause");
        return has(item) || (uploading && pauses >= scans);
      },
      pause: async () => {
        pauses += 1;
        commands.push("pause");
      },
    },
  );
  return { commands, log };
}

test("publishing runs one cargo call, then npm in plan order", async (t) => {
  const { commands } = await publish(t, { bump: "current" });
  assert.deepEqual(commands, [
    "cargo publish --locked -p crosstive -p crosstive-macros -p crosstive-runtime",
    "npm publish crosstive-kv-1.2.3.tgz --access public --tag latest",
    "npm publish crosstive-router-1.2.3.tgz --access public --tag latest",
    "npm publish crosstive-ui-1.2.3.tgz --access public --tag latest",
    "npm publish crosstive-cli-darwin-arm64-1.2.3.tgz --access public --tag latest",
    "npm publish crosstive-cli-linux-x64-1.2.3.tgz --access public --tag latest",
    "npm publish crosstive-1.2.3.tgz --access public --tag latest",
  ]);
});

test("crosstive waits until npm serves the packages before it", async (t) => {
  const { commands } = await publish(t, { bump: "current" }, { scans: 2 });
  assert.deepEqual(commands.slice(-3), [
    "pause",
    "pause",
    "npm publish crosstive-1.2.3.tgz --access public --tag latest",
  ]);
});

test("publishing gives up on a package npm never serves", async (t) => {
  await assert.rejects(
    publish(t, { bump: "current" }, { scans: Infinity }),
    /not served yet: .*@crosstive\/kv.*run publish again later/u,
  );
});

test("a lookup that fails is made again, before and after the uploads", async (t) => {
  const { commands: expected } = await publish(t, { bump: "current" });
  // The 8 packages and the repeat take lookups 1 to 9, the wait those after.
  const { commands } = await publish(
    t,
    { bump: "current" },
    { failures: [1, 12] },
  );
  assert.equal(commands[0], "pause");
  assert.equal(commands.filter((command) => command === "pause").length, 2);
  assert.deepEqual(
    commands.filter((command) => command !== "pause"),
    expected,
  );
});

test("publishing stops when a registry never answers", async (t) => {
  await assert.rejects(
    publish(
      t,
      { bump: "current" },
      { failures: Array.from({ length: 100 }, (_, index) => index + 1) },
    ),
    /could not look up .*: fetch failed/u,
  );
});

test("a dry run uploads nothing and waits for nothing", async (t) => {
  const { commands, log } = await publish(
    t,
    { bump: "patch" },
    { dryRun: true, scans: Infinity },
  );
  assert.equal(
    commands[0],
    "cargo publish --locked -p crosstive -p crosstive-macros -p crosstive-runtime --dry-run --allow-dirty",
  );
  assert.ok(
    commands.slice(1).every((command) => command.endsWith("--dry-run")),
  );
  assert.equal(log.at(-1), "checked crosstive@1.2.4");
});

test("a version a registry already has is skipped", async (t) => {
  const { commands, log } = await publish(
    t,
    { bump: "current" },
    {
      has: (item) => item.name !== "crosstive" || item.registry === "crates.io",
    },
  );
  assert.deepEqual(commands, [
    "npm publish crosstive-1.2.3.tgz --access public --tag latest",
  ]);
  assert.equal(log.filter((line) => line.startsWith("skipped")).length, 8);
});

test("publishing stops before the first upload when a tarball is missing", async (t) => {
  const root = repository(t);
  const commands = [];
  await assert.rejects(
    publishRelease(
      plan(root, { bump: "current" }),
      { tarballs: path.join(root, "out"), dryRun: false },
      {
        run: (...call) => commands.push(call),
        published: async () => false,
      },
    ),
    /missing .*crosstive-kv-1\.2\.3\.tgz/u,
  );
  assert.deepEqual(commands, []);
});
