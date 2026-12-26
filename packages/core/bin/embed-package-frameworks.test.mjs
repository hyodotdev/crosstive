import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const { embedFrameworks, loadedFrameworks } = createRequire(import.meta.url)(
  "./embed-package-frameworks.js",
);

test("the frameworks a binary loads are read from otool", () => {
  const output = `App:
\t@rpath/Analytics.framework/Analytics (compatibility version 1.0.0, current version 1.0.0)
\t@rpath/Optional.framework/Optional (compatibility version 1.0.0, current version 1.0.0, weak)
\t@rpath/libswift_Concurrency.dylib (compatibility version 1.0.0, current version 1.0.0)
\t/System/Library/Frameworks/UIKit.framework/UIKit (compatibility version 1.0.0, current version 1.0.0)
`;
  assert.deepEqual(loadedFrameworks(output), [
    { name: "Analytics", weak: false },
    { name: "Optional", weak: true },
  ]);
});

// The cases below build real frameworks, which needs Xcode's tools.
const xcode = { skip: process.platform !== "darwin" };

/** Directories of a build, and what the cases put there. */
function workshop(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-embed-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...parts) => path.join(root, ...parts);
  const [embedded, packages, archived] = [
    "embedded",
    "packages",
    "archived",
  ].map((name) => at(name));
  const compile = (output, uses, flags) => {
    const source = at("source.c");
    fs.writeFileSync(source, "int main(void) { return 0; }\n");
    fs.mkdirSync(path.dirname(output), { recursive: true });
    execFileSync("xcrun", [
      ...["--sdk", "iphonesimulator", "clang"],
      ...["-target", "arm64-apple-ios15.0-simulator", source, "-o", output],
      ...flags,
      ...uses,
    ]);
    return output;
  };
  /** Builds a dynamic framework that loads `uses`, and returns its binary. */
  const framework = (directory, name, uses = []) => {
    const binary = compile(
      path.join(directory, `${name}.framework`, name),
      uses,
      [
        "-dynamiclib",
        `-Wl,-install_name,@rpath/${name}.framework/${name}`,
        "-Wl,-headerpad_max_install_names",
      ],
    );
    fs.mkdirSync(path.join(path.dirname(binary), "Headers"));
    return binary;
  };
  const app = (uses) => compile(at("App"), uses, []);
  const embed = (binary, sign) =>
    embedFrameworks({ app: binary, embedded, packages, archived, sign });
  return { app, archived, embed, embedded, framework, packages };
}

test("the app gets the frameworks its pods load, and no others", xcode, (t) => {
  const { app, embed, embedded, framework, packages } = workshop(t);
  const logger = framework(packages, "Logger");
  const core = framework(packages, "Core", [logger]);
  framework(packages, "Unused");
  const analytics = framework(embedded, "Analytics", [core]);
  const messaging = framework(embedded, "Messaging", [core]);
  const signed = [];

  const binary = app([analytics, messaging]);
  assert.deepEqual(
    embed(binary, (file) => signed.push(path.basename(file))),
    { copied: ["Core", "Logger"], missing: [] },
  );
  assert.deepEqual(signed, ["Core.framework", "Logger.framework"]);
  assert.deepEqual(fs.readdirSync(embedded).sort(), [
    "Analytics.framework",
    "Core.framework",
    "Logger.framework",
    "Messaging.framework",
  ]);
  assert.deepEqual(fs.readdirSync(path.join(embedded, "Core.framework")), [
    "Core",
  ]);
});

test("a copy of an earlier build is replaced", xcode, (t) => {
  const { app, embed, embedded, framework, packages } = workshop(t);
  const core = framework(packages, "Core");
  const binary = app([framework(embedded, "Analytics", [core])]);
  embed(binary);
  const copy = path.join(embedded, "Core.framework");
  fs.writeFileSync(path.join(copy, "stale"), "");

  assert.deepEqual(embed(binary).copied, ["Core"]);
  assert.deepEqual(fs.readdirSync(copy), ["Core"]);
});

test("an archive's frameworks fill in what the app lacks", xcode, (t) => {
  const { app, archived, embed, embedded, framework } = workshop(t);
  const core = framework(archived, "Core");
  // An archive builds the pods' frameworks in the same directory.
  framework(archived, "Analytics", [core]);
  const analytics = framework(embedded, "Analytics", [core]);

  assert.deepEqual(embed(app([analytics])), { copied: ["Core"], missing: [] });
  assert.ok(fs.existsSync(path.join(embedded, "Analytics.framework/Headers")));
});

test("a framework that is nowhere is named", xcode, (t) => {
  const { app, embed, embedded, framework, packages } = workshop(t);
  const lost = framework(packages, "Lost");
  const binary = app([framework(embedded, "Analytics", [lost])]);
  fs.rmSync(path.dirname(lost), { recursive: true });

  assert.deepEqual(embed(binary), { copied: [], missing: ["Lost"] });
});
