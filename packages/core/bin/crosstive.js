#!/usr/bin/env node
"use strict";

// Runs the prebuilt `crosstive` binary for this machine. The binary comes
// from the `@crosstive/cli-<os>-<arch>` package npm installed as an optional
// dependency; CROSSTIVE_BINARY names another one, such as a local build.

const { spawnSync } = require("node:child_process");

const target = `${process.platform}-${process.arch}`;
const file = process.platform === "win32" ? "crosstive.exe" : "crosstive";

function findBinary() {
  if (process.env.CROSSTIVE_BINARY) return process.env.CROSSTIVE_BINARY;
  try {
    return require.resolve(`@crosstive/cli-${target}/bin/${file}`);
  } catch {
    return null;
  }
}

/** Prints the failure the way the binary would, and exits 1. */
function fail(code, message) {
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ ok: false, error: { code, message } }));
  } else {
    console.error(message);
  }
  process.exit(1);
}

const binary = findBinary();
if (!binary) {
  fail(
    "BINARY_NOT_FOUND",
    `crosstive has no prebuilt binary for ${target}, or your package manager skipped optional dependencies. ` +
      `Reinstall with optional dependencies enabled, or build crates/crosstive-cli and set CROSSTIVE_BINARY to the result.`,
  );
}

const result = spawnSync(binary, process.argv.slice(2), {
  stdio: "inherit",
  // A new app depends on the version of this package that created it.
  env: {
    ...process.env,
    CROSSTIVE_PACKAGE_VERSION: require("../package.json").version,
  },
});
if (result.error) {
  fail("BINARY_NOT_FOUND", `Could not run ${binary}: ${result.error.message}`);
}
// A binary stopped by a signal has no exit status.
process.exit(result.status ?? 1);
