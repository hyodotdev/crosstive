import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const check = fileURLToPath(
  new URL("./check-native-project.js", import.meta.url),
);

/** Runs the check against a stand-in binary that prints `answer`. */
function run(t, answer, status) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-check-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const binary = path.join(root, "crosstive");
  fs.writeFileSync(
    binary,
    `#!/bin/sh\necho "$*" > "${root}/arguments"\necho '${answer}'\nexit ${status}\n`,
    { mode: 0o755 },
  );
  const result = spawnSync(process.execPath, [check, "ios", root], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, CROSSTIVE_BINARY: binary },
  });
  const given = fs.readFileSync(path.join(root, "arguments"), "utf8");
  assert.equal(given, `build ios --check --json --root ${root}\n`);
  return result;
}

const unix = { skip: process.platform === "win32" };

test("an up-to-date project passes without a word", unix, (t) => {
  const result = run(t, '{"ok":true,"data":{"changes":[]}}', 0);
  assert.equal(result.stderr, "");
  assert.equal(result.status, 0);
});

test("a project that would change stops the build", unix, (t) => {
  const result = run(
    t,
    '{"ok":true,"data":{"changes":[{"change":"updated","path":"ios/App/Info.plist"}]}}',
    1,
  );
  assert.match(result.stderr, /^error: ios\/ is out of date: /u);
  assert.match(result.stderr, /`npx crosstive build ios --no-compile`/u);
  assert.equal(result.status, 1);
});

test("a check that cannot run warns and lets the build go on", unix, (t) => {
  const result = run(
    t,
    '{"ok":false,"error":{"code":"CONFIG_INVALID","message":"`${env.KEY}` is not set."}}',
    1,
  );
  assert.equal(
    result.stderr,
    "warning: Crosstive could not check that ios/ is up to date: `${env.KEY}` is not set.\n",
  );
  assert.equal(result.status, 0);
});
