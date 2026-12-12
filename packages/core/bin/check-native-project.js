#!/usr/bin/env node
"use strict";

// Stops a build started in Xcode or Android Studio when the native project
// no longer matches the app. The generated projects run it before they
// compile: `node check-native-project.js <platform> <app root>`.

const { spawnSync } = require("node:child_process");
const path = require("node:path");

const [platform, root] = process.argv.slice(2);

const result = spawnSync(
  process.execPath,
  [
    path.join(__dirname, "crosstive.js"),
    "build",
    platform,
    "--check",
    "--json",
    "--root",
    root,
  ],
  { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
);

let answer;
try {
  answer = JSON.parse(result.stdout);
} catch {
  answer = { ok: false, error: { message: "the check printed no result" } };
}

// Xcode shows a line that starts with `error:` or `warning:` as an issue.
if (!answer.ok) {
  // A check that cannot run, such as one that needs a variable only your
  // terminal has, does not stop the build.
  console.error(
    `warning: Crosstive could not check that ${platform}/ is up to date: ${answer.error.message}`,
  );
} else if (answer.data.changes.length > 0) {
  console.error(
    `error: ${platform}/ is out of date: crosstive.json, native/, or the installed modules changed after it was written. ` +
      `Run \`npx crosstive build ${platform} --no-compile\`, then build again.`,
  );
  process.exit(1);
}
