import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const { frameworkArguments, members, withoutSeen } = createRequire(
  import.meta.url,
)("./link-packages-once.js");

/** One member as BSD `ar` writes it: a long name sits in front of the data. */
function member(name, data) {
  const long = name.length > 16;
  const body = Buffer.concat([
    Buffer.from(
      long ? name.padEnd(name.length + (4 - (name.length % 4)), "\0") : "",
    ),
    Buffer.from(data),
  ]);
  const header =
    (long ? `#1/${body.length - data.length}` : name).padEnd(16) +
    "0".padEnd(12) +
    "0".padEnd(6) +
    "0".padEnd(6) +
    "644".padEnd(8) +
    String(body.length).padEnd(10) +
    "`\n";
  return Buffer.concat([
    Buffer.from(header),
    body,
    Buffer.alloc(body.length % 2, "\n"),
  ]);
}

const archive = (...parts) =>
  Buffer.concat([Buffer.from("!<arch>\n"), ...parts]);

test("an archive's members are read with short and long names", () => {
  const read = members(
    archive(member("a.o", "odd"), member("FirebaseCoreInternal.o", "even")),
  );
  assert.deepEqual(
    read.map(({ name }) => name),
    ["a.o", "FirebaseCoreInternal.o"],
  );
  assert.notEqual(read[0].hash, read[1].hash);
});

test("a later library loses the object files an earlier one holds", () => {
  const seen = new Set();
  const core = member("FirebaseCore.o", "the package");
  // A module's own file may have the name of a package's.
  const own = member("FirebaseMessaging.o", "the module");
  const sdk = member("FirebaseMessaging.o", "the package's messaging");
  const first = archive(member("__.SYMDEF", "table"), own, sdk, core);
  assert.equal(withoutSeen(first, seen), null);

  const other = member("FirebaseCrashlytics.o", "another module");
  const rest = withoutSeen(archive(other, core), seen);
  assert.deepEqual(
    members(rest).map(({ name }) => name),
    ["FirebaseCrashlytics.o"],
  );
  assert.deepEqual(rest, archive(other));
});

test("a library keeps two members of its own with the same bytes", () => {
  const twice = archive(member("a.o", "same"), member("b.o", "same"));
  assert.equal(withoutSeen(twice, new Set()), null);
});

test("a file that is not an archive is refused", () => {
  assert.throws(() => members(Buffer.from("not an archive")), /not an archive/);
});

test("the static frameworks of a directory become linker arguments", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-link-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const framework = (name, binary) => {
    fs.mkdirSync(path.join(root, `${name}.framework`));
    fs.writeFileSync(path.join(root, `${name}.framework`, name), binary);
  };
  framework("Thin", archive(member("a.o", "a")));
  // A universal binary: the table says where its first slice starts.
  const table = Buffer.alloc(32);
  table.writeUInt32BE(0xcafebabe, 0);
  table.writeUInt32BE(1, 4);
  table.writeUInt32BE(32, 16);
  framework("Fat", Buffer.concat([table, archive(member("a.o", "a"))]));
  framework("Dynamic", Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0, 0]));
  fs.mkdirSync(path.join(root, "Empty.framework"));
  assert.equal(frameworkArguments(root), "-framework Fat\n-framework Thin\n");
});
