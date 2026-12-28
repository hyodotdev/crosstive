import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { MIRRORED, auditVersions, treeVersion } from "./audit-versions.mjs";

const manifest = (file, version) => {
  if (file.endsWith(".json")) return JSON.stringify({ version });
  if (file.endsWith(".podspec")) return `s.version = '${version}'\n`;
  return `[package]\nname = "x"\nversion = "${version}"\n\n[dependencies]\nserde = { version = "9.9.9" }\n`;
};

/** A repository whose mirror and manifests all say `versions`. */
function repository(t, versions, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-versions-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = { "crosstive-versions.json": JSON.stringify(versions) };
  for (const [key, manifests] of Object.entries(MIRRORED)) {
    for (const file of manifests) files[file] = manifest(file, versions[key]);
  }
  for (const name of ["router", "ui"]) {
    files[`packages/${name}/package.json`] = JSON.stringify({
      name: `@crosstive/${name}`,
      version: versions.crosstive,
      peerDependencies: { crosstive: versions.crosstive },
    });
  }
  for (const [file, content] of Object.entries({ ...files, ...overrides })) {
    if (content === null) continue;
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

const VERSIONS = { spec: "1.0.0", crosstive: "0.3.1" };

test("passes when every manifest matches its mirror key", (t) => {
  assert.deepEqual(auditVersions(repository(t, VERSIONS)), []);
});

test("the repository passes", () => {
  assert.deepEqual(auditVersions(), []);
});

test("reports a manifest that differs from the mirror", (t) => {
  const root = repository(t, VERSIONS, {
    "packages/core/package.json": manifest("package.json", "0.3.0"),
    "crates/crosstive-cli/Cargo.toml": manifest("Cargo.toml", "0.4.0"),
    "packages/core/CrosstiveRuntime.podspec": "s.name = 'x'\n",
  });
  assert.deepEqual(auditVersions(root), [
    'packages/core/package.json is at 0.3.0; crosstive-versions.json "crosstive" is 0.3.1',
    'packages/core/CrosstiveRuntime.podspec is at no version; crosstive-versions.json "crosstive" is 0.3.1',
    'crates/crosstive-cli/Cargo.toml is at 0.4.0; crosstive-versions.json "crosstive" is 0.3.1',
  ]);
});

test("reports a library that needs a module of another version", (t) => {
  const root = repository(t, VERSIONS, {
    "packages/ui/package.json": JSON.stringify({
      name: "@crosstive/ui",
      version: "0.3.1",
      peerDependencies: {
        crosstive: "0.3.1",
        "@crosstive/haptics": "0.3.0",
        react: ">=19.0.0",
      },
    }),
    "modules/haptics/package.json": JSON.stringify({
      name: "@crosstive/haptics",
      version: "0.3.1",
      peerDependencies: { crosstive: "0.3.1" },
    }),
  });
  assert.deepEqual(auditVersions(root), [
    "packages/ui/package.json needs @crosstive/haptics 0.3.0; the tree has 0.3.1",
  ]);
});

test("reads the package version, not a dependency's", (t) => {
  const root = repository(t, VERSIONS, {
    "crates/crosstive/Cargo.toml":
      '[dependencies]\nserde = { version = "0.3.1" }\n\n[package]\nname = "x"\n',
  });
  assert.deepEqual(auditVersions(root), [
    'crates/crosstive/Cargo.toml is at no version; crosstive-versions.json "crosstive" is 0.3.1',
  ]);
});

test("rejects a module key and a value that is not a version", (t) => {
  const root = repository(t, { ...VERSIONS, kv: "1.0.0", spec: "next" });
  assert.deepEqual(auditVersions(root), [
    'crosstive-versions.json has the key "kv"; it mirrors only spec, crosstive',
    'crosstive-versions.json "spec" is not a version',
  ]);
});

test("reports a missing manifest and a crate with no key", (t) => {
  const root = repository(t, VERSIONS, {
    "packages/core/package.json": null,
    "crates/crosstive-new/Cargo.toml": manifest("Cargo.toml", "0.1.0"),
  });
  assert.deepEqual(auditVersions(root), [
    "packages/core/package.json is missing; update MIRRORED in audit-versions.mjs",
    "crates/crosstive-new/Cargo.toml follows no mirror key; add it to MIRRORED in audit-versions.mjs",
  ]);
});

test("a module is at the runtime's version or a later patch, for that runtime", (t) => {
  const module = (version, runtime) =>
    JSON.stringify({ version, peerDependencies: { crosstive: runtime } });
  const root = repository(t, VERSIONS, {
    "modules/audio/package.json": module("0.3.10", "0.3.1"),
    "modules/device/package.json": module("0.2.0", "0.3.0"),
    "modules/kv/package.json": module("0.3.1", "0.3.1"),
    "modules/zip/package.json": module("0.4.0", "0.3.1"),
  });
  assert.deepEqual(auditVersions(root), [
    "modules/device/package.json is at 0.2.0; it needs 0.3.1 or a later patch of it",
    'modules/device/package.json needs crosstive 0.3.0; crosstive-versions.json "crosstive" is 0.3.1',
    "modules/zip/package.json is at 0.4.0; it needs 0.3.1 or a later patch of it",
  ]);
  assert.equal(treeVersion(root), "0.3.10");
});
