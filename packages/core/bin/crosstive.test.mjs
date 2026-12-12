import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const launcher = fileURLToPath(new URL("./crosstive.js", import.meta.url));
const packageJson = fileURLToPath(new URL("../package.json", import.meta.url));
const version = JSON.parse(fs.readFileSync(packageJson, "utf8")).version;
const target = `${process.platform}-${process.arch}`;

/** An installed `crosstive` package: the launcher in a `node_modules`. */
function installed(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-launcher-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const core = path.join(root, "node_modules/crosstive");
  fs.mkdirSync(path.join(core, "bin"), { recursive: true });
  fs.copyFileSync(launcher, path.join(core, "bin/crosstive.js"));
  fs.copyFileSync(packageJson, path.join(core, "package.json"));
  return { root, launcher: path.join(core, "bin/crosstive.js") };
}

/** A stand-in binary that reports what it was given. */
function fakeBinary(directory) {
  const file = path.join(directory, "crosstive");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    file,
    '#!/bin/sh\necho "args=$* version=$CROSSTIVE_PACKAGE_VERSION"\nexit 3\n',
    { mode: 0o755 },
  );
  return file;
}

const run = (file, args, env = {}) =>
  spawnSync(process.execPath, [file, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });

const unix = { skip: process.platform === "win32" };

test("runs the binary of the installed target package", unix, (t) => {
  const { root, launcher } = installed(t);
  fakeBinary(path.join(root, `node_modules/@crosstive/cli-${target}/bin`));
  const result = run(launcher, ["build", "ios", "--check"]);
  assert.equal(result.stdout, `args=build ios --check version=${version}\n`);
  assert.equal(result.status, 3);
});

test("CROSSTIVE_BINARY names another binary", unix, (t) => {
  const { root, launcher } = installed(t);
  const binary = fakeBinary(path.join(root, "local"));
  const result = run(launcher, ["doctor"], { CROSSTIVE_BINARY: binary });
  assert.equal(result.stdout, `args=doctor version=${version}\n`);
  assert.equal(result.status, 3);
});

test("says so when no binary is installed", (t) => {
  const { launcher } = installed(t);
  const plain = run(launcher, ["doctor"]);
  assert.equal(plain.status, 1);
  assert.equal(plain.stdout, "");
  assert.match(plain.stderr, new RegExp(`no prebuilt binary for ${target}`));

  const json = run(launcher, ["doctor", "--json"]);
  assert.equal(json.status, 1);
  assert.equal(json.stderr, "");
  const envelope = JSON.parse(json.stdout);
  assert.equal(envelope.ok, false);
  assert.equal(envelope.error.code, "BINARY_NOT_FOUND");
});

test("reports a binary that cannot run", (t) => {
  const { root, launcher } = installed(t);
  const result = run(launcher, ["doctor", "--json"], {
    CROSSTIVE_BINARY: path.join(root, "missing"),
  });
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).error.code, "BINARY_NOT_FOUND");
});
