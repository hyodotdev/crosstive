#!/usr/bin/env node
"use strict";

// Under `use_frameworks! :linkage => :dynamic`, Xcode builds a Swift package
// that two pods use into a dynamic framework of its own, which CocoaPods does
// not copy into the app: the app links and then stops when it starts. The
// generated iOS project runs this last, as
// `node embed-package-frameworks.js`, with the build settings Xcode sets. It
// starts from what the app already holds, so it copies the package frameworks
// the app loads and no others.

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

/** The frameworks `otool -L` says a binary loads from the app, by name. */
function loadedFrameworks(output) {
  return [
    ...output.matchAll(/^\s+@rpath\/([^/]+)\.framework\/\S+ (.*)$/gm),
  ].map(([, name, rest]) => ({ name, weak: /, weak\)$/.test(rest) }));
}

function run(tool, args) {
  const result = spawnSync("xcrun", [tool, ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${tool} ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout;
}

/**
 * Copies into `embedded` the package frameworks that `app`, or a framework in
 * `embedded`, loads. Those of `packages` replace a copy of an earlier build.
 * An archive has none there, but builds them among `archived`, beside the
 * pods' own, so only what `embedded` lacks is taken from it. Returns the
 * names of the frameworks copied, and of those found nowhere.
 */
function embedFrameworks({ app, embedded, packages, archived, sign }) {
  const binaryOf = (directory, name) =>
    path.join(directory, `${name}.framework`, name);
  const held = fs.existsSync(embedded)
    ? fs
        .readdirSync(embedded)
        .filter((name) => name.endsWith(".framework"))
        .map((name) => path.basename(name, ".framework"))
    : [];
  const seen = new Set();
  const queue = [
    app,
    ...held
      .map((name) => binaryOf(embedded, name))
      .filter((binary) => fs.existsSync(binary)),
  ];
  const copied = [];
  const missing = [];
  while (queue.length > 0) {
    for (const { name, weak } of loadedFrameworks(
      run("otool", ["-L", queue.shift()]),
    )) {
      if (seen.has(name)) {
        continue;
      }
      seen.add(name);
      const built = (directory) => fs.existsSync(binaryOf(directory, name));
      const source = built(packages)
        ? packages
        : !held.includes(name) && built(archived)
          ? archived
          : undefined;
      if (source === undefined) {
        if (!weak && !held.includes(name)) {
          missing.push(name);
        }
        continue;
      }
      const from = fs.realpathSync(path.join(source, `${name}.framework`));
      const to = path.join(embedded, `${name}.framework`);
      fs.rmSync(to, { recursive: true, force: true });
      // An app needs no headers or modules of a framework it holds.
      fs.cpSync(from, to, {
        recursive: true,
        verbatimSymlinks: true,
        filter: (file) =>
          !["Headers", "PrivateHeaders", "Modules"].includes(
            path.relative(from, file),
          ),
      });
      sign?.(to);
      copied.push(name);
      queue.push(binaryOf(embedded, name));
    }
  }
  return { copied, missing };
}

module.exports = { embedFrameworks, loadedFrameworks };

if (require.main === module) {
  try {
    const env = process.env;
    const identity = env.EXPANDED_CODE_SIGN_IDENTITY;
    const { copied, missing } = embedFrameworks({
      app: path.join(env.TARGET_BUILD_DIR, env.EXECUTABLE_PATH),
      embedded: path.join(env.TARGET_BUILD_DIR, env.FRAMEWORKS_FOLDER_PATH),
      packages: path.join(env.BUILT_PRODUCTS_DIR, "PackageFrameworks"),
      archived: path.join(
        env.OBJROOT,
        "UninstalledProducts",
        env.PLATFORM_NAME,
      ),
      sign:
        identity && env.CODE_SIGNING_ALLOWED !== "NO"
          ? (framework) =>
              run("codesign", [
                "--force",
                "--sign",
                identity,
                "--timestamp=none",
                "--preserve-metadata=identifier,entitlements",
                framework,
              ])
          : undefined,
    });
    copied.forEach((name) => console.log(`${name}: copied into the app.`));
    // Xcode shows a line that starts with `warning:` or `error:` as an issue.
    missing.forEach((name) =>
      console.log(
        `warning: The app loads ${name}.framework, which no pod or Swift package put into it.`,
      ),
    );
  } catch (error) {
    console.error(
      `error: Crosstive could not copy the frameworks of Swift packages: ${error.message}`,
    );
    process.exit(1);
  }
}
