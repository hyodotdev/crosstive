#!/usr/bin/env node
// Turns the device log of an example-app run into a conformance report.
// Usage: report.mjs --platform <id> --device <description> < device-log
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../../../", import.meta.url);

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
}

/**
 * The directory of each module by the name its spec gives it: the `Images`
 * module lives in `modules/image`.
 */
function moduleDirectories() {
  const directories = {};
  for (const directory of readdirSync(new URL("modules/", ROOT))) {
    const snapshot = `modules/${directory}/spec.ir.json`;
    if (existsSync(new URL(snapshot, ROOT))) {
      directories[readJson(snapshot).name] = directory;
    }
  }
  return directories;
}

/** A conformance line the example app logs: status, module, case, detail. */
const LINE =
  /CrosstiveExample (PASS|FAIL|BLOCKED) conformance \/ (\w+) \/ (.*?)(?:: (.*))?$/;

/**
 * Builds the report from the log text. It names the suite, runtime, and spec
 * versions, because a result without them says nothing about another version.
 */
export function buildReport(log, { platform, device }) {
  const versions = readJson("crosstive-versions.json");
  const directories = moduleDirectories();
  const modules = {};
  const summary = { pass: 0, fail: 0, blocked: 0 };
  for (const line of log.split("\n")) {
    const match = LINE.exec(line.trimEnd());
    if (!match) {
      continue;
    }
    const [, label, module, name, detail = ""] = match;
    const status = label.toLowerCase();
    modules[module] ??= {
      version: readJson(`modules/${directories[module]}/package.json`).version,
      results: [],
    };
    modules[module].results.push({ case: name, status, detail });
    summary[status] += 1;
  }
  return {
    suiteVersion: readJson("packages/conformance/package.json").version,
    runtimeVersion: versions.crosstive,
    specVersion: versions.spec,
    platform,
    device,
    summary,
    modules,
  };
}

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0 || !process.argv[index + 1]) {
    throw new Error(
      `Usage: report.mjs --platform <id> --device <description> < device-log`,
    );
  }
  return process.argv[index + 1];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = buildReport(readFileSync(0, "utf8"), {
    platform: option("platform"),
    device: option("device"),
  });
  console.log(JSON.stringify(report, null, 2));
}
