import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  auditLauncher,
  buildArguments,
  cliPackage,
  filesContaining,
  missingLibraries,
  remapCargoHome,
  targets,
  templateNotice,
  thirdPartyNotices,
} from "./pack-npm.mjs";

test("the crosstive package names every binary package", () => {
  assert.deepEqual(auditLauncher(), []);
});

test("a binary package installs only on its own platform", () => {
  const windows = targets().find((target) => target.name === "win32-x64");
  assert.deepEqual(cliPackage(windows, "1.2.3"), {
    name: "@crosstive/cli-win32-x64",
    version: "1.2.3",
    description: "The crosstive command line tool for Windows on x64.",
    license: "MIT",
    author: "hyodotdev",
    homepage: "https://github.com/hyodotdev/crosstive",
    repository: {
      type: "git",
      url: "git+https://github.com/hyodotdev/crosstive.git",
      directory: "packages/cli-binaries",
    },
    os: ["win32"],
    cpu: ["x64"],
    files: ["bin", "THIRD_PARTY_NOTICES.md"],
  });
});

test("target names are what Node reports for the platform", () => {
  for (const target of targets()) {
    assert.equal(target.name, `${target.os}-${target.cpu}`);
  }
});

test("a target the host cannot link is built with a cross tool", () => {
  const mac = { os: "darwin", cpu: "arm64" };
  const linux = { os: "linux", cpu: "x64" };
  const build = (name, host) =>
    buildArguments(
      targets().find((target) => target.name === name),
      host,
    ).join(" ");

  assert.equal(build("darwin-arm64", mac), "build");
  assert.equal(build("darwin-x64", mac), "build");
  assert.equal(build("linux-x64", mac), "zigbuild");
  assert.equal(build("win32-x64", mac), "xwin build");
  assert.equal(build("linux-x64", linux), "build");
  assert.equal(build("linux-arm64", linux), "zigbuild");
  assert.throws(
    () => build("darwin-arm64", linux),
    /cannot be built on linux/u,
  );
});

test("reports a missing or stale launcher dependency", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-pack-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), JSON.stringify(value));
  };
  write("crosstive-versions.json", { crosstive: "0.2.0" });
  write("packages/cli-binaries/targets.json", [
    { name: "linux-x64", os: "linux", cpu: "x64" },
  ]);
  write("packages/core/package.json", {
    optionalDependencies: { "@crosstive/cli-linux-x64": "0.1.0" },
  });
  assert.deepEqual(auditLauncher(root), [
    'packages/core/package.json "optionalDependencies" must be {"@crosstive/cli-linux-x64":"0.2.0"}',
  ]);
});

test("lists the prebuilt libraries a Rust module lacks", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-pack-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ir = { platforms: ["android", "ios"] };
  assert.deepEqual(missingLibraries(root, ir, ["arm64-v8a", "x86"]), [
    "rust/dist/*.xcframework",
    "rust/dist/android/arm64-v8a/*.a",
    "rust/dist/android/x86/*.a",
  ]);
  const dist = path.join(root, "rust/dist");
  fs.mkdirSync(path.join(dist, "CrosstiveKvRust.xcframework"), {
    recursive: true,
  });
  fs.mkdirSync(path.join(dist, "android/arm64-v8a"), { recursive: true });
  fs.writeFileSync(path.join(dist, "android/arm64-v8a/libcts_kv.a"), "");
  assert.deepEqual(missingLibraries(root, ir, ["arm64-v8a", "x86"]), [
    "rust/dist/android/x86/*.a",
  ]);
});

test("binaries name the Cargo home as cargo/", () => {
  assert.equal(
    remapCargoHome("x86_64-pc-windows-msvc", {}, "/home/me"),
    'target.x86_64-pc-windows-msvc.rustflags=["--remap-path-prefix=/home/me/.cargo=cargo"]',
  );
  assert.equal(
    remapCargoHome(
      "aarch64-apple-darwin",
      { CARGO_HOME: "/opt/cargo" },
      "/home/me",
    ),
    'target.aarch64-apple-darwin.rustflags=["--remap-path-prefix=/opt/cargo=cargo"]',
  );
});

test("finds the packed files that name a path", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-pack-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "lib"));
  fs.writeFileSync(path.join(root, "lib/a.a"), "panic at /home/me/src/x.rs");
  fs.writeFileSync(path.join(root, "b.js"), "clean");
  assert.deepEqual(filesContaining(root, "/home/me"), [
    path.join("lib", "a.a"),
  ]);
});

test("notices name each crate a binary contains, with its license", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-notices-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const crate = (name, files) => {
    fs.mkdirSync(path.join(root, name));
    for (const [file, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, name, file), text);
    }
    return path.join(root, name, "Cargo.toml");
  };
  const registry = "registry+https://github.com/rust-lang/crates.io-index";
  const packages = [
    {
      id: "app",
      name: "app",
      version: "1.0.0",
      source: null,
      manifest_path: crate("app", {}),
    },
    {
      id: "zeta",
      name: "zeta",
      version: "2.0.0",
      license: "MIT OR Apache-2.0",
      source: registry,
      manifest_path: crate("zeta", {
        "LICENSE-MIT": "MIT text",
        "LICENSE-APACHE": "Apache text",
      }),
    },
    {
      id: "alpha",
      name: "alpha",
      version: "0.1.0",
      license: "MIT",
      repository: "https://example.com/alpha",
      source: registry,
      manifest_path: crate("alpha", {}),
    },
    {
      id: "tool",
      name: "tool",
      version: "1.0.0",
      source: registry,
      manifest_path: crate("tool", {}),
    },
  ];
  const normal = (pkg) => ({ pkg, dep_kinds: [{ kind: null }] });
  const metadata = {
    packages,
    resolve: {
      root: "app",
      nodes: [
        {
          id: "app",
          deps: [normal("zeta"), { pkg: "tool", dep_kinds: [{ kind: "dev" }] }],
        },
        { id: "zeta", deps: [normal("alpha")] },
        { id: "alpha", deps: [] },
        { id: "tool", deps: [] },
      ],
    },
  };
  const notices = thirdPartyNotices(metadata);
  const headings = notices.match(/^## .+$/gm);
  assert.deepEqual(headings, ["## alpha 0.1.0", "## zeta 2.0.0"]);
  assert.match(notices, /Apache text\n\n---\n\nMIT text/);
  assert.match(
    notices,
    /ships no license file\. Its source: https:\/\/example\.com\/alpha/,
  );
});

test("the CLI's notices cover the React Native template", () => {
  assert.match(templateNotice(), /^## @react-native-community\/template$/m);
  assert.match(templateNotice(), /Copyright \(c\)/);
});
