import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  auditModule,
  auditRepository,
  expectedFiles,
  strayWords,
} from "./audit-module-parity.mjs";
import { memberName } from "../packages/docs/lib/platforms.mjs";

const SAMPLES = "apps/example/src/samples/samples.json";

const CODEGEN_CONFIG = (name) => ({
  name: `Crosstive${name}Spec`,
  type: "modules",
  jsSrcsDir: "src",
  ios: {
    modulesProvider: { [`Crosstive${name}`]: `Crosstive${name}Provider` },
  },
});

/** Writes `files` (path → text or JSON value) under a new directory. */
function repository(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-parity-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const text =
      typeof content === "string" ? content : JSON.stringify(content);
    fs.writeFileSync(target, text);
  }
  return root;
}

/** A complete rust-kind module `Kv` with one member. */
function thickModule(overrides = {}) {
  return {
    "modules/kv/spec.ir.json": {
      name: "Kv",
      kind: "rust",
      platforms: ["android", "ios"],
      members: [{ name: "get_all", kind: "sync" }],
    },
    "modules/kv/crosstive-module.json": { status: "implemented" },
    "modules/kv/package.json": {
      codegenConfig: CODEGEN_CONFIG("Kv"),
      files: expectedFiles("rust"),
    },
    "modules/kv/rust/src/lib.rs": "fn get_all(&self) -> Vec<String> { vec![] }",
    "modules/kv/rust/tests/kv.rs": "assert!(kv.get_all().is_empty());",
    "modules/kv/src/index.ts": "getAll(): string[] { return native.getAll(); }",
    "packages/docs/content/modules/kv.md":
      "---\ntitle: Kv\ngenerated: api kv\n---\n",
    "packages/conformance/suites/kv.json": {
      cases: [{ name: "all", steps: [{ call: "getAll" }] }],
    },
    "apps/example/src/conformance.ts": "await runSuite(suites.Kv, Kv, host)",
    [SAMPLES]: [{ id: "notes", modules: ["kv"] }],
    ...overrides,
  };
}

/** A complete platform-kind module `Device` with a member per platform rule. */
function thinModule(overrides = {}) {
  return {
    "modules/device/spec.ir.json": {
      name: "Device",
      kind: "platform",
      platforms: ["android", "ios", "web"],
      members: [
        { name: "model", kind: "sync" },
        { name: "idfv_ios", kind: "sync", platforms: ["ios"] },
        { name: "battery_changed", kind: "event" },
      ],
    },
    "modules/device/crosstive-module.json": { status: "implemented" },
    "modules/device/package.json": {
      codegenConfig: CODEGEN_CONFIG("Device"),
      files: expectedFiles("platform"),
    },
    "modules/device/ios/DeviceModule.swift":
      "func model() {} func idfvIOS() {} func batteryChanged() {}",
    "modules/device/android/DeviceModule.kt":
      "fun model() {} fun batteryChanged() {}",
    "modules/device/web/index.ts":
      "export function model() {} export const onBatteryChanged = () => {};",
    "modules/device/src/index.ts": "model() idfvIOS() onBatteryChanged(",
    "packages/docs/content/modules/device.md":
      "---\ntitle: Device\ngenerated: flags doctor, api device\n---\n",
    "packages/conformance/suites/device.json": {
      cases: [
        {
          name: "all",
          steps: [
            { call: "model" },
            { call: "idfvIOS" },
            { event: "batteryChanged" },
          ],
        },
      ],
    },
    "apps/example/src/conformance.ts": "runSuite(suites.Device, Device, host)",
    [SAMPLES]: [{ id: "device", modules: ["device"] }],
    ...overrides,
  };
}

/** Both modules in one repository, with the example running both suites. */
function bothModules(thick = {}, thin = {}) {
  return {
    ...thickModule(thick),
    ...thinModule(thin),
    "apps/example/src/conformance.ts":
      "runSuite(suites.Kv, Kv, host) runSuite(suites.Device, Device, host)",
    [SAMPLES]: [{ id: "vault", modules: ["kv", "device"] }],
  };
}

const problems = (root, directory) => auditModule(root, directory).problems;

test("the repository's modules pass", () => {
  assert.deepEqual(
    auditRepository().flatMap((result) => result.problems),
    [],
  );
});

test("member names follow the platform suffix rule", () => {
  assert.equal(memberName("random_bytes"), "randomBytes");
  assert.equal(memberName("idfv_ios"), "idfvIOS");
  assert.equal(memberName("sdk_int_android"), "sdkIntAndroid");
});

test("complete modules of both kinds pass", (t) => {
  const root = repository(t, bothModules());
  assert.deepEqual(
    auditRepository(root).map(({ directory, status, problems }) => ({
      directory,
      status,
      problems,
    })),
    [
      { directory: "modules/device", status: "implemented", problems: [] },
      { directory: "modules/kv", status: "implemented", problems: [] },
    ],
  );
});

test("each missing layer of a thick module is named", (t) => {
  const root = repository(
    t,
    thickModule({
      "modules/kv/rust/src/lib.rs": "",
      "modules/kv/rust/tests/kv.rs": "",
      "modules/kv/src/index.ts": "",
      "packages/docs/content/modules/kv.md":
        "---\ntitle: Kv\ngenerated: api kvs\n---\n",
      "packages/conformance/suites/kv.json": { cases: [] },
      "apps/example/src/conformance.ts": "",
    }),
  );
  assert.deepEqual(problems(root, "modules/kv"), [
    "modules/kv: `getAll` has no Rust implementation in rust/src/",
    "modules/kv: `getAll` has no Rust test in rust/tests/",
    "modules/kv: `getAll` has no export in src/index.ts",
    "modules/kv: `getAll` has no conformance case",
    "modules/kv: `Kv` has no conformance run in apps/example",
    "modules/kv: `Kv` has no docs page packages/docs/content/modules/kv.md",
  ]);
});

test("a thin member must exist on each platform its spec targets", (t) => {
  const root = repository(
    t,
    thinModule({
      "modules/device/android/DeviceModule.kt": "fun batteryChanged() {}",
    }),
  );
  assert.deepEqual(problems(root, "modules/device"), [
    "modules/device: `model` has no implementation in android/",
  ]);
});

test("a platform-only member wired into the other platform is a bug", (t) => {
  const root = repository(
    t,
    thinModule({
      "modules/device/android/DeviceModule.kt":
        "fun model() {} fun idfvIOS() {} fun batteryChanged() {}",
    }),
  );
  assert.deepEqual(problems(root, "modules/device"), [
    "modules/device: `idfvIOS` is implemented in android/, a platform its spec excludes",
  ]);
});

test("a stub that only fails is rejected", (t) => {
  const root = repository(
    t,
    bothModules(
      {
        "modules/kv/rust/src/lib.rs":
          "fn get_all(&self) -> Vec<String> { todo!() }",
      },
      {
        "modules/device/android/DeviceModule.kt":
          'fun model() = TODO("later") fun batteryChanged() {}',
      },
    ),
  );
  assert.deepEqual(problems(root, "modules/kv"), [
    "modules/kv: rust/src/ holds a stub that only fails",
  ]);
  assert.deepEqual(problems(root, "modules/device"), [
    "modules/device: android/ holds a stub that only fails",
  ]);
});

test("a wrong codegenConfig name is rejected", (t) => {
  const root = repository(
    t,
    thickModule({
      "modules/kv/package.json": {
        codegenConfig: { ...CODEGEN_CONFIG("Kv"), name: "CrosstiveKVSpec" },
        files: expectedFiles("rust"),
      },
    }),
  );
  assert.match(problems(root, "modules/kv")[0], /"codegenConfig" must be/u);
});

test("a module with a view names its container in codegenConfig", (t) => {
  const files = thinModule();
  const ir = files["modules/device/spec.ir.json"];
  ir.views = [{ name: "Badge", props: "BadgeProps", members: [] }];
  files["apps/example/src/viewFixtures.tsx"] = "<Badge />";
  const root = repository(t, files);
  assert.match(
    problems(root, "modules/device")[0],
    /"type":"all".*"componentProvider":\{"CrosstiveDeviceView":"CrosstiveDeviceViewComponentView"\}/u,
  );
});

test("a view needs a check that draws it in the example", (t) => {
  const files = thinModule();
  const ir = files["modules/device/spec.ir.json"];
  ir.members = [];
  ir.views = [{ name: "Badge", props: "BadgeProps", members: [] }];
  files["apps/example/src/conformance.ts"] = "";
  const missing = "modules/device: `Badge` has no view check in apps/example";
  assert.ok(problems(repository(t, files), "modules/device").includes(missing));
  files["apps/example/src/viewFixtures.tsx"] = '<Badge label="one" />';
  const drawn = problems(repository(t, files), "modules/device");
  assert.ok(!drawn.includes(missing));
  assert.ok(!drawn.some((problem) => problem.includes("conformance run")));
});

test("a module needs a sample in the example", (t) => {
  const root = repository(
    t,
    thickModule({ [SAMPLES]: [{ id: "device", modules: ["device"] }] }),
  );
  assert.deepEqual(problems(root, "modules/kv"), [
    "modules/kv: `Kv` has no sample in apps/example/src/samples/samples.json",
  ]);
});

test("a package that does not ship its implementation is rejected", (t) => {
  const root = repository(
    t,
    thickModule({
      "modules/kv/package.json": {
        codegenConfig: CODEGEN_CONFIG("Kv"),
        files: ["src", "types", "generated", "ios", "android"],
      },
    }),
  );
  assert.deepEqual(problems(root, "modules/kv"), [
    'modules/kv: package.json "files" must include rust/dist, *.podspec, Package.swift, react-native.config.js, spec.ir.json, crosstive-module.json; the published package cannot build without them',
  ]);
});

test("a spec-only module passes until every layer exists", (t) => {
  const specOnly = repository(t, {
    "modules/kv/spec.ir.json": thickModule()["modules/kv/spec.ir.json"],
    "modules/kv/crosstive-module.json": { status: "spec" },
  });
  assert.deepEqual(auditModule(specOnly, "modules/kv"), {
    problems: [],
    status: "spec",
  });

  const stale = repository(
    t,
    thickModule({ "modules/kv/crosstive-module.json": { status: "spec" } }),
  );
  assert.deepEqual(problems(stale, "modules/kv"), [
    'modules/kv: every layer exists; set "status" to "implemented"',
  ]);
});

test("a module without a status or an IR snapshot is rejected", (t) => {
  const root = repository(t, {
    "modules/kv/spec.ir.json": thickModule()["modules/kv/spec.ir.json"],
    "modules/kv/crosstive-module.json": { status: "done" },
    "modules/device/package.json": {},
  });
  assert.deepEqual(problems(root, "modules/kv"), [
    'modules/kv: crosstive-module.json must set "status" to one of: spec, implemented',
  ]);
  assert.deepEqual(problems(root, "modules/device"), [
    "modules/device: spec.ir.json is missing; run `bun run generate`",
  ]);
});

test("a platform module implements every member the web runs", (t) => {
  const root = repository(
    t,
    thinModule({
      "modules/device/web/index.ts": "export function model() {}",
    }),
  );
  assert.deepEqual(problems(root, "modules/device"), [
    "modules/device: `batteryChanged` has no implementation in web/",
  ]);
});

test("refuses another word for what every module names the same", () => {
  const problems = strayWords({
    name: "Radio",
    members: [
      { name: "available" },
      { name: "is_available" },
      { name: "wait", params: [{ name: "seconds" }] },
    ],
    records: [
      { name: "Song", fields: [{ name: "duration" }, { name: "duration_ms" }] },
      { name: "Show", fields: [{ name: "starts_at_ms" }, { name: "ends_at" }] },
    ],
    enums: [
      { name: "RadioAccess", variants: ["Granted", "Denied"] },
      { name: "RadioPermission", variants: ["Granted", "Denied"] },
    ],
    errors: [
      {
        name: "TunerError",
        variants: [
          { name: "Unsupported" },
          { name: "InvalidStation" },
          { name: "InvalidInput" },
          { name: "NoSuchSong" },
        ],
      },
    ],
  });
  assert.deepEqual(problems, [
    "`TunerError.Unsupported` is `Unavailable`",
    "`TunerError.InvalidStation` is `InvalidInput`",
    "`TunerError.NoSuchSong` is `NotFound`",
    "error `TunerError` is `RadioError`",
    "enum `RadioAccess` ends in `Permission`",
    "member `available` starts with `is_`",
    "`Song.duration` is a moment that ends in `_at` or a length in `_ms`",
    "`Show.starts_at_ms` is a moment that ends in `_at` or a length in `_ms`",
    "`wait.seconds` is a moment that ends in `_at` or a length in `_ms`",
  ]);
});
