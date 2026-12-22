import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  COMPATIBILITY_FILE,
  auditModule,
  bumpSatisfies,
  classifyChanges,
  formatType,
  main,
  parseVersion,
  requiredBump,
  smallestBump,
} from "./audit-spec-semver.mjs";

const STRING = { kind: "string" };
const U32 = { kind: "u32" };
const option = (of) => ({ kind: "option", of });
const list = (of) => ({ kind: "list", of });
const map = (of) => ({ kind: "map", of });
const record = (name) => ({ kind: "record", name });
const enumeration = (name) => ({ kind: "enum", name });

const field = (name, type) => ({ name, type });
const breaking = (message) => ({ level: "breaking", message });
const minor = (message) => ({ level: "minor", message });

function ir(overrides = {}) {
  return {
    irVersion: 1,
    name: "Kv",
    kind: "rust",
    platforms: ["android", "ios"],
    members: [],
    records: [],
    enums: [],
    errors: [],
    ...overrides,
  };
}

function member(name, overrides = {}) {
  return {
    name,
    kind: "sync",
    params: [],
    returns: { kind: "unit" },
    ...overrides,
  };
}

/** The changes from a module with `before` members to one with `after`. */
function memberChanges(before, after) {
  return classifyChanges(ir({ members: before }), ir({ members: after }));
}

test("formats a type the way a spec author reads it", () => {
  assert.equal(formatType(STRING), "string");
  assert.equal(formatType(option(STRING)), "option<string>");
  assert.equal(formatType(list(record("Profile"))), "list<record Profile>");
  assert.equal(
    formatType(map(option(enumeration("Color")))),
    "map<option<enum Color>>",
  );
});

test("identical snapshots have no changes", () => {
  const snapshot = ir({
    members: [member("get", { params: [field("key", STRING)] })],
  });

  assert.deepEqual(classifyChanges(snapshot, structuredClone(snapshot)), []);
});

test("removing a member is breaking and adding one is minor", () => {
  assert.deepEqual(memberChanges([member("get")], [member("keys")]), [
    breaking("member `get` removed"),
    minor("member `keys` added"),
  ]);
});

test("changing a member's kind is breaking", () => {
  assert.deepEqual(
    memberChanges([member("get")], [member("get", { kind: "async" })]),
    [breaking("member `get` kind changed from `sync` to `async`")],
  );
});

test("changing a return type is breaking", () => {
  assert.deepEqual(
    memberChanges(
      [member("get", { returns: STRING })],
      [member("get", { returns: option(STRING) })],
    ),
    [
      breaking(
        "member `get` return type changed from `string` to `option<string>`",
      ),
    ],
  );
});

test("an event's return type is reported as its payload", () => {
  assert.deepEqual(
    memberChanges(
      [member("changed", { kind: "event", returns: STRING })],
      [member("changed", { kind: "event", returns: U32 })],
    ),
    [breaking("member `changed` payload type changed from `string` to `u32`")],
  );
});

test("changing, adding, or dropping an error type is breaking", () => {
  assert.deepEqual(
    memberChanges(
      [member("get", { error: "KvError" }), member("set")],
      [member("get", { error: "StoreError" }), member("set", { error: "E" })],
    ),
    [
      breaking(
        "member `get` error type changed from `KvError` to `StoreError`",
      ),
      breaking("member `set` error type changed from `none` to `E`"),
    ],
  );
});

test("changing a parameter's type is breaking", () => {
  assert.deepEqual(
    memberChanges(
      [member("set", { params: [field("key", STRING), field("ttl", U32)] })],
      [member("set", { params: [field("key", STRING), field("ttl", STRING)] })],
    ),
    [
      breaking(
        "member `set` parameter 2 type changed from `ttl: u32` to `ttl: string`",
      ),
    ],
  );
});

test("adding a parameter is breaking", () => {
  assert.deepEqual(
    memberChanges(
      [member("set", { params: [field("key", STRING)] })],
      [member("set", { params: [field("key", STRING), field("ttl", U32)] })],
    ),
    [breaking("member `set` parameter 2 `ttl: u32` added")],
  );
});

test("adding optional parameters at the end is minor", () => {
  const key = field("key", STRING);
  const ttl = field("ttl", option(U32));
  const params = (...params) => [member("set", { params })];
  assert.deepEqual(memberChanges(params(key), params(key, ttl)), [
    minor("member `set` parameter 2 `ttl: option<u32>` added"),
  ]);
  assert.deepEqual(
    memberChanges(params(key), params(key, ttl, field("tag", STRING))),
    [
      breaking("member `set` parameter 2 `ttl: option<u32>` added"),
      breaking("member `set` parameter 3 `tag: string` added"),
    ],
  );
});

test("an options record at the end may be left out, by its name", () => {
  const spec = (params, fields) =>
    ir({
      members: [member("open", { params })],
      records: [{ name: "Options", fields }],
    });
  const options = field("options", record("Options"));
  const title = field("title", option(STRING));
  assert.deepEqual(
    classifyChanges(spec([], [title]), spec([options], [title])),
    [minor("member `open` parameter 1 `options: record Options` added")],
  );
  assert.deepEqual(
    classifyChanges(
      spec([options], [title]),
      spec([{ ...options, name: "content" }], [title]),
    ),
    [
      breaking(
        "member `open` parameter 1 `content: record Options` can no longer be left out",
      ),
    ],
  );
});

test("removing a parameter is breaking", () => {
  assert.deepEqual(
    memberChanges(
      [member("set", { params: [field("key", STRING), field("ttl", U32)] })],
      [member("set", { params: [field("key", STRING)] })],
    ),
    [breaking("member `set` parameter 2 `ttl: u32` removed")],
  );
});

test("reordering parameters is breaking", () => {
  assert.deepEqual(
    memberChanges(
      [member("set", { params: [field("key", STRING), field("ttl", U32)] })],
      [member("set", { params: [field("ttl", U32), field("key", STRING)] })],
    ),
    [
      breaking(
        "member `set` parameters reordered from `(key, ttl)` to `(ttl, key)`",
      ),
    ],
  );
});

test("swapping two parameters of one type is still a reorder", () => {
  assert.deepEqual(
    memberChanges(
      [
        member("set", {
          params: [field("key", STRING), field("value", STRING)],
        }),
      ],
      [
        member("set", {
          params: [field("value", STRING), field("key", STRING)],
        }),
      ],
    ),
    [
      breaking(
        "member `set` parameters reordered from `(key, value)` to `(value, key)`",
      ),
    ],
  );
});

test("renaming a parameter is not a change", () => {
  assert.deepEqual(
    memberChanges(
      [member("get", { params: [field("key", STRING)] })],
      [member("get", { params: [field("name", STRING)] })],
    ),
    [],
  );
});

test("narrowing a member's platforms is breaking", () => {
  assert.deepEqual(
    memberChanges(
      // No `platforms` means every platform of the module.
      [member("get"), member("set", { platforms: ["android", "ios"] })],
      [
        member("get", { platforms: ["ios"] }),
        member("set", { platforms: ["android"] }),
      ],
    ),
    [
      breaking("member `get` no longer runs on `android`"),
      breaking("member `set` no longer runs on `ios`"),
    ],
  );
});

test("widening a member's platforms is minor", () => {
  assert.deepEqual(
    memberChanges([member("idfv", { platforms: ["ios"] })], [member("idfv")]),
    [minor("member `idfv` now also runs on `android`")],
  );
});

test("removing a module platform is breaking, reported once", () => {
  assert.deepEqual(
    classifyChanges(
      ir({ members: [member("get")] }),
      ir({ platforms: ["ios"], members: [member("get")] }),
    ),
    [breaking("module platform `android` removed")],
  );
});

test("adding a module platform is minor, reported once", () => {
  assert.deepEqual(
    classifyChanges(
      ir({ platforms: ["ios"], members: [member("get")] }),
      ir({ members: [member("get")] }),
    ),
    [minor("module platform `android` added")],
  );
});

test("renaming the module is breaking", () => {
  assert.deepEqual(classifyChanges(ir(), ir({ name: "Store" })), [
    breaking("module renamed from `Kv` to `Store`"),
  ]);
});

test("the module's implementation kind is not part of the contract", () => {
  assert.deepEqual(classifyChanges(ir(), ir({ kind: "platform" })), []);
});

test("removing a record is breaking and adding one is minor", () => {
  assert.deepEqual(
    classifyChanges(
      ir({ records: [{ name: "Report", fields: [] }] }),
      ir({ records: [{ name: "Summary", fields: [] }] }),
    ),
    [breaking("record `Report` removed"), minor("record `Summary` added")],
  );
});

test("removing a record field or changing its type is breaking", () => {
  assert.deepEqual(
    classifyChanges(
      ir({
        records: [
          {
            name: "Report",
            fields: [field("freed", U32), field("keys", U32)],
          },
        ],
      }),
      ir({
        records: [{ name: "Report", fields: [field("keys", option(U32))] }],
      }),
    ),
    [
      breaking("record `Report` field `freed` removed"),
      breaking(
        "record `Report` field `keys` type changed from `u32` to `option<u32>`",
      ),
    ],
  );
});

test("a field added to a record that is only returned is minor", () => {
  const snapshot = (fields) =>
    ir({
      members: [member("compact", { returns: record("Report") })],
      records: [{ name: "Report", fields }],
    });

  assert.deepEqual(
    classifyChanges(
      snapshot([field("freed", U32)]),
      snapshot([field("freed", U32), field("keys", U32)]),
    ),
    [minor("record `Report` field `keys: u32` added")],
  );
});

test("a field added to a record a member takes is breaking", () => {
  const snapshot = (fields) =>
    ir({
      members: [member("save", { params: [field("profile", record("P"))] })],
      records: [{ name: "P", fields }],
    });

  assert.deepEqual(
    classifyChanges(
      snapshot([field("name", STRING)]),
      snapshot([field("name", STRING), field("age", U32)]),
    ),
    [
      breaking(
        "record `P` field `age: u32` added to a type callers pass in, so they must now supply it",
      ),
    ],
  );
  assert.deepEqual(
    classifyChanges(
      snapshot([field("name", STRING)]),
      snapshot([field("name", STRING), field("age", option(U32))]),
    ),
    [minor("record `P` field `age: option<u32>` added")],
  );
});

test("input reachability follows a list inside another record's field", () => {
  const snapshot = (addressFields) =>
    ir({
      members: [member("save", { params: [field("profile", record("P"))] })],
      records: [
        { name: "P", fields: [field("homes", list(record("Address")))] },
        { name: "Address", fields: addressFields },
      ],
    });

  assert.deepEqual(
    classifyChanges(
      snapshot([field("city", STRING)]),
      snapshot([field("city", STRING), field("zip", STRING)]),
    ),
    [
      breaking(
        "record `Address` field `zip: string` added to a type callers pass in, so they must now supply it",
      ),
    ],
  );
});

test("input reachability follows options, maps, and variant fields", () => {
  const snapshot = (leafFields) =>
    ir({
      members: [
        member("draw", { params: [field("shape", option(enumeration("S")))] }),
      ],
      records: [{ name: "Leaf", fields: leafFields }],
      enums: [
        {
          name: "S",
          variants: [
            { name: "Dot" },
            { name: "Tree", fields: [field("leaves", map(record("Leaf")))] },
          ],
        },
      ],
    });

  assert.deepEqual(
    classifyChanges(snapshot([]), snapshot([field("hue", U32)])),
    [
      breaking(
        "record `Leaf` field `hue: u32` added to a type callers pass in, so they must now supply it",
      ),
    ],
  );
});

test("an optional field of a record that is also returned must be supplied", () => {
  const save = member("save", { params: [field("profile", record("P"))] });
  const load = member("load", { returns: record("P") });
  const snapshot = (members, fields) =>
    ir({ members, records: [{ name: "P", fields }] });
  const age = field("age", option(U32));

  assert.deepEqual(
    classifyChanges(snapshot([save, load], []), snapshot([save, load], [age])),
    [
      breaking(
        "record `P` field `age: option<u32>` added to a type callers pass in, so they must now supply it",
      ),
    ],
  );
  assert.deepEqual(
    classifyChanges(snapshot([save], [age]), snapshot([save, load], [age])),
    [
      minor("member `load` added"),
      breaking(
        "record `P` field `age` can no longer be left out, since the module now returns the type",
      ),
    ],
  );
});

test("a view's props, commands, events, and platforms are its contract", () => {
  const view = (members, overrides) => ({
    name: "Image",
    props: "ImageProps",
    members,
    ...overrides,
  });
  const snapshot = (views, fields = []) =>
    ir({ views, records: [{ name: "ImageProps", fields }] });
  const failed = member("failed", { kind: "event" });

  assert.deepEqual(classifyChanges(ir(), snapshot([view([])])), [
    minor("view `Image` added"),
    minor("record `ImageProps` added"),
  ]);
  assert.deepEqual(classifyChanges(snapshot([view([])]), snapshot([])), [
    breaking("view `Image` removed"),
  ]);
  assert.deepEqual(
    classifyChanges(
      snapshot([view([failed])]),
      snapshot([view([], { platforms: ["ios"] })], [field("source", STRING)]),
    ),
    [
      breaking("view `Image` no longer runs on `android`"),
      breaking("view `Image` member `failed` removed"),
      breaking(
        "record `ImageProps` field `source: string` added to a type callers pass in, so they must now supply it",
      ),
    ],
  );
});

test("a type that becomes an input only now breaks no existing caller", () => {
  assert.deepEqual(
    classifyChanges(
      ir({
        members: [member("load", { returns: record("P") })],
        records: [{ name: "P", fields: [] }],
      }),
      ir({
        members: [
          member("load", { returns: record("P") }),
          member("save", { params: [field("profile", record("P"))] }),
        ],
        records: [{ name: "P", fields: [field("age", U32)] }],
      }),
    ),
    [minor("member `save` added"), minor("record `P` field `age: u32` added")],
  );
});

test("removing an enum or an error is breaking and adding one is minor", () => {
  assert.deepEqual(
    classifyChanges(
      ir({
        enums: [{ name: "Color", variants: [] }],
        errors: [{ name: "KvError", variants: [] }],
      }),
      ir({
        enums: [{ name: "Shade", variants: [] }],
        errors: [{ name: "StoreError", variants: [] }],
      }),
    ),
    [
      breaking("enum `Color` removed"),
      minor("enum `Shade` added"),
      breaking("error `KvError` removed"),
      minor("error `StoreError` added"),
    ],
  );
});

test("removing a variant is breaking and adding one is minor", () => {
  assert.deepEqual(
    classifyChanges(
      ir({
        enums: [{ name: "Color", variants: [{ name: "Red" }] }],
        errors: [{ name: "KvError", variants: [{ name: "Io" }] }],
      }),
      ir({
        enums: [{ name: "Color", variants: [{ name: "Blue" }] }],
        errors: [{ name: "KvError", variants: [{ name: "Corrupted" }] }],
      }),
    ),
    [
      breaking("enum `Color` variant `Red` removed"),
      minor("enum `Color` variant `Blue` added"),
      breaking("error `KvError` variant `Io` removed"),
      minor("error `KvError` variant `Corrupted` added"),
    ],
  );
});

test("removing a variant field or changing its type is breaking", () => {
  const snapshot = (fields) =>
    ir({ errors: [{ name: "KvError", variants: [{ name: "Io", fields }] }] });

  assert.deepEqual(
    classifyChanges(
      snapshot([field("message", STRING), field("code", U32)]),
      snapshot([field("code", STRING)]),
    ),
    [
      breaking("error `KvError` variant `Io` field `message` removed"),
      breaking(
        "error `KvError` variant `Io` field `code` type changed from `u32` to `string`",
      ),
    ],
  );
});

test("a variant field added to an enum a member takes is breaking", () => {
  const snapshot = (fields) =>
    ir({
      members: [
        member("paint", { params: [field("color", enumeration("C"))] }),
      ],
      enums: [{ name: "C", variants: [{ name: "Rgb", fields }] }],
    });

  assert.deepEqual(
    // A variant without data carries no `fields` key in the IR.
    classifyChanges(snapshot(undefined), snapshot([field("alpha", U32)])),
    [
      breaking(
        "enum `C` variant `Rgb` field `alpha: u32` added to a type callers pass in, so they must now supply it",
      ),
    ],
  );
});

test("a variant field added to a returned enum or to an error is minor", () => {
  const snapshot = (fields) =>
    ir({
      members: [member("color", { returns: enumeration("C"), error: "E" })],
      enums: [{ name: "C", variants: [{ name: "Rgb", fields }] }],
      errors: [{ name: "E", variants: [{ name: "Io", fields }] }],
    });

  assert.deepEqual(
    classifyChanges(snapshot([]), snapshot([field("detail", STRING)])),
    [
      minor("enum `C` variant `Rgb` field `detail: string` added"),
      minor("error `E` variant `Io` field `detail: string` added"),
    ],
  );
});

test("docs and requirements are not part of the contract", () => {
  assert.deepEqual(
    classifyChanges(
      ir({
        docs: "Key-value storage.",
        members: [
          member("get", {
            docs: "Reads a key.",
            params: [field("key", STRING)],
            requires: [{ platform: "ios", value: "NSFaceIDUsageDescription" }],
          }),
        ],
        records: [
          { name: "Report", docs: "Old.", fields: [field("freed", U32)] },
        ],
        errors: [{ name: "KvError", variants: [{ name: "Io", docs: "Old." }] }],
      }),
      ir({
        docs: "Persistent key-value storage.",
        members: [member("get", { params: [field("key", STRING)] })],
        records: [
          {
            name: "Report",
            docs: "New.",
            fields: [{ ...field("freed", U32), docs: "Bytes reclaimed." }],
          },
        ],
        errors: [{ name: "KvError", variants: [{ name: "Io", docs: "New." }] }],
      }),
    ),
    [],
  );
});

test("the required bump is the strongest change", () => {
  assert.equal(requiredBump([]), null);
  assert.equal(requiredBump([minor("a")]), "minor");
  assert.equal(requiredBump([minor("a"), breaking("b")]), "breaking");
});

test("parses a version and drops its prerelease suffix", () => {
  assert.deepEqual(parseVersion("1.2.3"), { major: 1, minor: 2, patch: 3 });
  assert.deepEqual(parseVersion("2.0.0-rc.1"), {
    major: 2,
    minor: 0,
    patch: 0,
  });
  assert.equal(parseVersion("1.2"), null);
  assert.equal(parseVersion(undefined), null);
});

test("from 1.0 on, breaking needs a major bump and minor a minor bump", () => {
  assert.equal(smallestBump("1.2.0", "breaking"), "major");
  assert.equal(bumpSatisfies("1.2.0", "2.0.0", "breaking"), true);
  assert.equal(bumpSatisfies("1.2.0", "1.3.0", "breaking"), false);
  assert.equal(bumpSatisfies("1.2.0", "1.2.1", "breaking"), false);

  assert.equal(smallestBump("1.2.0", "minor"), "minor");
  assert.equal(bumpSatisfies("1.2.0", "2.0.0", "minor"), true);
  assert.equal(bumpSatisfies("1.2.0", "1.3.0", "minor"), true);
  assert.equal(bumpSatisfies("1.2.0", "1.2.1", "minor"), false);
  assert.equal(bumpSatisfies("1.2.0", "1.2.0", "minor"), false);
});

test("before 1.0, breaking needs a minor bump and minor any higher version", () => {
  assert.equal(smallestBump("0.4.2", "breaking"), "minor");
  assert.equal(bumpSatisfies("0.4.2", "1.0.0", "breaking"), true);
  assert.equal(bumpSatisfies("0.4.2", "0.5.0", "breaking"), true);
  assert.equal(bumpSatisfies("0.4.2", "0.4.3", "breaking"), false);

  assert.equal(smallestBump("0.4.2", "minor"), "patch");
  assert.equal(bumpSatisfies("0.4.2", "0.4.3", "minor"), true);
  assert.equal(bumpSatisfies("0.4.2", "0.5.0", "minor"), true);
  assert.equal(bumpSatisfies("0.4.2", "0.4.2", "minor"), false);
});

test("a lower version never satisfies a bump", () => {
  assert.equal(bumpSatisfies("1.2.0", "1.1.9", "minor"), false);
  assert.equal(bumpSatisfies("0.4.2", "0.3.9", "breaking"), false);
  // A higher minor does not make up for a lower major.
  assert.equal(bumpSatisfies("2.1.0", "1.9.0", "minor"), false);
});

test("a prerelease suffix does not count as a bump", () => {
  assert.equal(bumpSatisfies("1.2.0", "2.0.0-beta.1", "breaking"), true);
  assert.equal(bumpSatisfies("1.2.0", "1.2.0-beta.1", "minor"), false);
});

test("without changes any version passes", () => {
  assert.equal(bumpSatisfies("1.2.0", "1.2.0", null), true);
  assert.equal(bumpSatisfies("1.2.0", "1.0.0", null), true);
});

test("a module lists only the changes that set its required bump", () => {
  const baseline = {
    version: "1.2.0",
    ir: ir({ members: [member("get", { returns: STRING })] }),
  };
  const current = (version) => ({
    version,
    ir: ir({
      members: [member("get", { returns: option(STRING) }), member("keys")],
    }),
  });

  assert.deepEqual(auditModule("kv", baseline, current("1.2.1")), [
    "modules/kv: breaking: member `get` return type changed from `string` to `option<string>`; version 1.2.0 → 1.2.1 needs a major bump.",
  ]);
  assert.deepEqual(auditModule("kv", baseline, current("2.0.0")), []);
});

test("a minor change names the bump its baseline needs", () => {
  const snapshots = (version) => [
    { version, ir: ir() },
    { version, ir: ir({ members: [member("keys")] }) },
  ];

  assert.deepEqual(auditModule("kv", ...snapshots("1.2.0")), [
    "modules/kv: minor: member `keys` added; version 1.2.0 → 1.2.0 needs a minor bump.",
  ]);
  assert.deepEqual(auditModule("kv", ...snapshots("0.4.2")), [
    "modules/kv: minor: member `keys` added; version 0.4.2 → 0.4.2 needs a patch bump.",
  ]);
});

function withTemporaryRepository(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-semver-"));

  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function writeJson(root, file, value) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`);
}

function writeBaseline(root, minimumStableRelease) {
  writeJson(root, COMPATIBILITY_FILE, { minimumStableRelease });
}

/** Writes a module; without a `version` it gets no package.json. */
function writeModule(root, name, snapshot, version) {
  writeJson(root, `modules/${name}/spec.ir.json`, snapshot);
  if (version !== undefined) {
    writeJson(root, `modules/${name}/package.json`, { version });
  }
}

// Runs in the throwaway repository only: no inherited GIT_DIR, no user config.
function git(root, ...args) {
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Crosstive",
      "-c",
      "user.email=audit@example.com",
      ...args,
    ],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_NOSYSTEM: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
}

/** Commits the directory as it stands and tags it as the stable release. */
function tagRelease(root, tag) {
  git(root, "init", "--quiet", "--initial-branch=main");
  git(root, "add", "--all");
  git(root, "commit", "--quiet", "--message", "release");
  git(root, "tag", tag);
}

function runMain(root) {
  const lines = [];
  const output = {
    log: (line) => lines.push(line),
    error: (line) => lines.push(line),
  };

  return { code: main(root, output), lines };
}

test("without a stable baseline there is nothing to compare", () => {
  withTemporaryRepository((root) => {
    writeBaseline(root, null);
    writeModule(root, "kv", ir({ members: [member("get")] }));

    assert.deepEqual(runMain(root), {
      code: 0,
      lines: [
        "Spec semver audit: no stable baseline yet (`minimumStableRelease` is null in specs/module-spec/compatibility.json); nothing to compare.",
      ],
    });
  });
});

test("a missing or malformed compatibility file fails", () => {
  const finding =
    "specs/module-spec/compatibility.json must be JSON whose `minimumStableRelease` is null before the first stable release, then the git tag of the last one";

  withTemporaryRepository((root) => {
    assert.deepEqual(runMain(root), {
      code: 1,
      lines: [finding, "Spec semver audit failed: 1 finding."],
    });

    writeJson(root, COMPATIBILITY_FILE, {});
    assert.deepEqual(runMain(root).lines[0], finding);

    writeBaseline(root, "--output=elsewhere");
    assert.deepEqual(runMain(root).lines[0], finding);
  });
});

test("a baseline that is not a commit here fails", () => {
  withTemporaryRepository((root) => {
    writeBaseline(root, "v1.0.0");
    writeModule(root, "kv", ir(), "1.0.0");
    tagRelease(root, "v1.0.0");
    writeBaseline(root, "v9.9.9");

    assert.deepEqual(runMain(root), {
      code: 1,
      lines: [
        "specs/module-spec/compatibility.json names `v9.9.9`, which is not a commit in this repository; run `git fetch --tags` or correct `minimumStableRelease`",
        "Spec semver audit failed: 1 finding.",
      ],
    });
  });
});

test("a breaking change since the release needs its version bump", () => {
  withTemporaryRepository((root) => {
    const released = ir({ members: [member("get", { returns: STRING })] });
    const changed = ir({
      members: [member("get", { returns: option(STRING) })],
    });

    writeBaseline(root, "v1.0.0");
    writeModule(root, "kv", released, "1.2.0");
    writeModule(root, "device", ir({ name: "Device" }), "1.0.0");
    tagRelease(root, "v1.0.0");

    // Unchanged modules pass at any version.
    assert.deepEqual(runMain(root), {
      code: 0,
      lines: ["Spec semver audit: clean; 2 modules compared with `v1.0.0`."],
    });

    writeModule(root, "kv", changed, "1.2.1");
    assert.deepEqual(runMain(root), {
      code: 1,
      lines: [
        "modules/kv: breaking: member `get` return type changed from `string` to `option<string>`; version 1.2.0 → 1.2.1 needs a major bump.",
        "Spec semver audit failed: 1 finding.",
      ],
    });

    writeModule(root, "kv", changed, "2.0.0");
    assert.equal(runMain(root).code, 0);
  });
});

test("a new module is not checked and a removed one is breaking", () => {
  withTemporaryRepository((root) => {
    writeBaseline(root, "v1.0.0");
    writeModule(root, "kv", ir(), "1.0.0");
    tagRelease(root, "v1.0.0");

    // New since the release, so not even its missing package.json counts.
    writeModule(root, "crypto", ir({ name: "Crypto" }));
    assert.deepEqual(runMain(root), {
      code: 0,
      lines: ["Spec semver audit: clean; 1 module compared with `v1.0.0`."],
    });

    fs.rmSync(path.join(root, "modules/kv"), { recursive: true });
    assert.deepEqual(runMain(root), {
      code: 1,
      lines: [
        "modules/kv: breaking: module removed since `v1.0.0`; it has no version left to bump, so restore it or move `minimumStableRelease` to a release without it.",
        "Spec semver audit failed: 1 finding.",
      ],
    });
  });
});

test("a module without a readable version cannot be compared", () => {
  withTemporaryRepository((root) => {
    writeBaseline(root, "v1.0.0");
    writeModule(root, "kv", ir(), "1.0.0");
    writeModule(root, "device", ir({ name: "Device" }), "1.0.0");
    tagRelease(root, "v1.0.0");

    fs.rmSync(path.join(root, "modules/kv/package.json"));
    writeJson(root, "modules/device/package.json", { version: "next" });

    assert.deepEqual(runMain(root), {
      code: 1,
      lines: [
        'modules/device: package.json in the working tree needs a MAJOR.MINOR.PATCH `version`, found "next"',
        "modules/kv: package.json is missing in the working tree, so there is no version to compare",
        "Spec semver audit failed: 2 findings.",
      ],
    });
  });
});

test("a release that shipped no module version cannot be a baseline", () => {
  withTemporaryRepository((root) => {
    writeBaseline(root, "v1.0.0");
    writeModule(root, "kv", ir());
    tagRelease(root, "v1.0.0");
    writeModule(root, "kv", ir(), "1.0.0");

    assert.deepEqual(runMain(root), {
      code: 1,
      lines: [
        "modules/kv: package.json is missing in `v1.0.0`, so there is no version to compare",
        "Spec semver audit failed: 1 finding.",
      ],
    });
  });
});

test("an IR version this audit does not read fails instead of passing", () => {
  withTemporaryRepository((root) => {
    writeBaseline(root, "v1.0.0");
    writeModule(root, "kv", ir(), "1.0.0");
    tagRelease(root, "v1.0.0");
    writeModule(root, "kv", ir({ irVersion: 2 }), "1.0.0");

    assert.deepEqual(runMain(root), {
      code: 1,
      lines: [
        "modules/kv: spec.ir.json in the working tree is not IR version 1; regenerate it with `bun run generate`, or teach scripts/audit-spec-semver.mjs the new IR shape",
        "Spec semver audit failed: 1 finding.",
      ],
    });
  });
});
