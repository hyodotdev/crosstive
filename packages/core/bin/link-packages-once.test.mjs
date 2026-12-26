import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const script = createRequire(import.meta.url).resolve(
  "./link-packages-once.js",
);
const {
  frameworkArguments,
  keepOneSignature,
  linkPackagesOnce,
  members,
  withoutSeen,
} = createRequire(import.meta.url)(script);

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
  framework("Pods_App", archive(member("a.o", "a")));
  framework("Dynamic", Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0, 0]));
  fs.mkdirSync(path.join(root, "Empty.framework"));
  assert.equal(frameworkArguments(root), "-framework Fat\n-framework Thin\n");
});

test("one signature of each binary framework stays", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-link-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write("Ads.signature", "ads");
  write("PodA/Ads.signature", "ads");
  write("PodA/Maps.signature", "maps");
  write("PodB/Maps.signature", "maps");
  // Another SDK's file, which Xcode has to report.
  write("PodB/Ads.signature", "other");

  assert.deepEqual(keepOneSignature(root), [
    path.join(root, "PodA/Ads.signature"),
    path.join(root, "PodB/Maps.signature"),
  ]);
  assert.ok(fs.existsSync(path.join(root, "Ads.signature")));
  assert.ok(fs.existsSync(path.join(root, "PodA/Maps.signature")));
  assert.ok(fs.existsSync(path.join(root, "PodB/Ads.signature")));
});

// The cases below build real libraries, which needs Xcode's tools.
const xcode = { skip: process.platform !== "darwin" };
const xcrun = (...args) => execFileSync("xcrun", args, { encoding: "utf8" });

/** A directory to build libraries in, with what the cases do there. */
function workshop(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-link-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...parts) => path.join(root, ...parts);
  const output = at("linked");
  /** Compiles a C file that defines `symbol` for `arch`. */
  const object = (symbol, arch) => {
    const source = at(`${symbol}.c`);
    fs.writeFileSync(source, `int ${symbol}(void) { return 1; }\n`);
    const target = `${arch}-apple-ios15.0-simulator`;
    const built = at(`${symbol}-${arch}.o`);
    xcrun(
      "--sdk",
      "iphonesimulator",
      "clang",
      "-target",
      target,
      "-c",
      source,
      "-o",
      built,
    );
    return built;
  };
  /** Builds `lib<name>.a` from `symbols`, with one slice per architecture. */
  const library = (name, symbols, archs = ["arm64"]) => {
    const slices = archs.map((arch) => {
      const slice = at(`${name}-${arch}.a`);
      const objects = symbols.map((symbol) => object(symbol, arch));
      xcrun("libtool", "-static", "-o", slice, ...objects);
      return slice;
    });
    const built = at(`lib${name}.a`);
    if (archs.length === 1) {
      fs.renameSync(slices[0], built);
    } else {
      xcrun("lipo", "-create", ...slices, "-output", built);
    }
    return built;
  };
  /** The symbols the linked copy of `name` defines for `arch`. */
  const symbols = (name, arch = "arm64") =>
    xcrun("nm", "-arch", arch, "-gUj", path.join(output, `lib${name}.a`))
      .split("\n")
      .filter((line) => line.startsWith("_"))
      .sort();
  const state = () =>
    fs.readdirSync(output).map((name) => {
      const { ino, mtimeMs } = fs.statSync(path.join(output, name));
      return { name, ino, mtimeMs };
    });
  return { at, output, library, symbols, state };
}

test("the app's copy of a later library holds a package once", xcode, (t) => {
  const { output, library, symbols } = workshop(t);
  const first = library("First", ["first", "package"]);
  const second = library("Second", ["second", "package"]);
  const pristine = [first, second].map((file) => fs.readFileSync(file));
  // The order of the list does not decide which library keeps the package.
  linkPackagesOnce([second, first], output);

  assert.deepEqual(symbols("First"), ["_first", "_package"]);
  assert.deepEqual(symbols("Second"), ["_second"]);
  assert.deepEqual(fs.readdirSync(output), ["libFirst.a", "libSecond.a"]);
  assert.deepEqual(
    [first, second].map((file) => fs.readFileSync(file)),
    pristine,
  );
  assert.deepEqual(
    fs.readFileSync(path.join(output, "libFirst.a")),
    pristine[0],
  );
  // The copy links: both symbols resolve, and none is defined twice.
  const main = path.join(output, "..", "main.c");
  fs.writeFileSync(
    main,
    "int first(void); int second(void); int package(void);\nint main(void) { return first() + second() + package(); }\n",
  );
  xcrun(
    ...["--sdk", "iphonesimulator", "clang"],
    ...["-target", "arm64-apple-ios15.0-simulator", "-Wl,-all_load", main],
    ...[`-L${output}`, "-lFirst", "-lSecond", "-o", `${main}.out`],
  );
});

test("each slice of a universal library is handled by itself", xcode, (t) => {
  const { output, library, symbols } = workshop(t);
  const both = ["arm64", "x86_64"];
  const first = library("First", ["first", "package"], both);
  const second = library("Second", ["second", "package"], both);
  const thin = library("Third", ["third", "package"], ["x86_64"]);
  linkPackagesOnce([first, second, thin], output);

  for (const arch of both) {
    assert.deepEqual(symbols("First", arch), ["_first", "_package"]);
    assert.deepEqual(symbols("Second", arch), ["_second"]);
  }
  assert.deepEqual(symbols("Third", "x86_64"), ["_third"]);
  const archs = xcrun("lipo", "-archs", path.join(output, "libSecond.a"));
  assert.deepEqual(archs.trim().split(" ").sort(), both);
});

test("a second run writes nothing", xcode, (t) => {
  const { output, library, state } = workshop(t);
  const libraries = [
    library("First", ["first", "package"], ["arm64", "x86_64"]),
    library("Second", ["second", "package"], ["arm64", "x86_64"]),
    library("Third", ["third", "package"]),
  ];
  linkPackagesOnce(libraries, output);
  const before = state();
  assert.equal(before.length, 3);
  linkPackagesOnce(libraries, output);
  assert.deepEqual(state(), before);
});

test(
  "a library gets its object files back when the keeper goes",
  xcode,
  (t) => {
    const { at, output, library, symbols } = workshop(t);
    const first = library("First", ["first", "package"]);
    const second = library("Second", ["second", "package"]);
    linkPackagesOnce([first, second], output);
    assert.deepEqual(symbols("Second"), ["_second"]);

    // The pod of the first library was removed; its product is still there.
    linkPackagesOnce([second], output);
    assert.deepEqual(fs.readdirSync(output), ["libSecond.a"]);
    assert.deepEqual(symbols("Second"), ["_package", "_second"]);

    // The first library comes back without the package: the second keeps it.
    fs.rmSync(first);
    linkPackagesOnce([library("First", ["first"]), second], output);
    assert.deepEqual(symbols("First"), ["_first"]);
    assert.deepEqual(symbols("Second"), ["_package", "_second"]);
    assert.throws(
      () => linkPackagesOnce([at("libMissing.a")], output),
      /libMissing\.a is not built/,
    );
  },
);

test(
  "the command reads the list and writes the frameworks file once",
  xcode,
  (t) => {
    const { at, library } = workshop(t);
    const products = at("products");
    fs.mkdirSync(path.join(products, "Sdk.framework"), { recursive: true });
    fs.copyFileSync(
      library("Sdk", ["sdk"]),
      path.join(products, "Sdk.framework", "Sdk"),
    );
    // A library of a pod the app no longer has is in the directory, not the list.
    fs.copyFileSync(
      library("Stale", ["stale", "package"]),
      at("products", "libAStale.a"),
    );
    const list = at("libraries.txt");
    const first = library("First", ["first", "package"]);
    fs.writeFileSync(
      list,
      `${first}\n${library("Second", ["second", "package"])}\n`,
    );
    const command = () => execFileSync("node", [script, products, list]);
    command();
    const linked = path.join(products, "crosstive-linked-libraries");
    assert.deepEqual(fs.readdirSync(linked), ["libFirst.a", "libSecond.a"]);
    assert.deepEqual(
      fs.readFileSync(path.join(linked, "libFirst.a")),
      fs.readFileSync(first),
    );
    const frameworks = path.join(products, "crosstive-package-frameworks.txt");
    assert.equal(fs.readFileSync(frameworks, "utf8"), "-framework Sdk\n");
    const { ino, mtimeMs } = fs.statSync(frameworks);
    command();
    assert.equal(fs.statSync(frameworks).ino, ino);
    assert.equal(fs.statSync(frameworks).mtimeMs, mtimeMs);
  },
);
