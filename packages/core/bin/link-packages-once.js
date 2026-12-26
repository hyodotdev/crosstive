#!/usr/bin/env node
"use strict";

// Xcode puts a Swift package into the static library, or the static framework,
// of every pod that uses it, so an app with two such pods links the package twice and fails with
// duplicate symbols. The generated iOS project runs this before it links:
// `node link-packages-once.js <products directory> <list of libraries>`. The
// list is a file with the path of one pod library per line. The script
// writes a copy of each into `LINKED`, which the app links instead: of the
// object files two libraries both hold, only the first library, by name,
// keeps its copy. The pods' own libraries are only read, so every run starts
// from what Xcode built.
//
// A package's binary framework is in no pod's library, so the script also
// lists the static frameworks of the products directory in `FRAMEWORKS`, a
// file of linker arguments the app's link reads. The directory does not say
// which package a framework came from: one of a package the app no longer
// uses is linked until the build directory is cleaned.
//
// Xcode also puts the signature of a binary framework beside every copy it
// makes, and an archive fails when it collects two of one name. The script
// leaves one of each.

const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAGIC = "!<arch>\n";
const HEADER = 60;

/** The members of a BSD `ar` archive, each with the bytes of its header and data. */
function members(archive) {
  if (archive.toString("latin1", 0, MAGIC.length) !== MAGIC) {
    throw new Error("not an archive");
  }
  const found = [];
  let at = MAGIC.length;
  while (at + HEADER <= archive.length) {
    const header = archive.toString("latin1", at, at + HEADER);
    const size = Number(header.slice(48, 58));
    // A long name, written as `#1/<length>`, is the start of the data.
    const long = /^#1\/(\d+)/.exec(header);
    const named = long ? Number(long[1]) : 0;
    const data = at + HEADER;
    const name = long
      ? archive.toString("utf8", data, data + named).replace(/\0+$/, "")
      : header.slice(0, 16).trimEnd();
    // Data ends on an even offset.
    const end = Math.min(data + size + (size % 2), archive.length);
    found.push({
      name,
      bytes: archive.subarray(at, end),
      hash: createHash("sha256")
        .update(archive.subarray(data + named, data + size))
        .digest("hex"),
    });
    at = end;
  }
  return found;
}

/**
 * The archive without the object files `seen` already holds, or `null` when
 * it has none of them. Adds the object files it keeps to `seen`.
 */
function withoutSeen(archive, seen) {
  // The table of contents names what was dropped; `ranlib` writes a new one.
  const objects = members(archive).filter(
    ({ name }) => !name.startsWith("__.SYMDEF"),
  );
  const kept = objects.filter(({ hash }) => !seen.has(hash));
  // Two members of one library with the same bytes both stay.
  kept.forEach(({ hash }) => seen.add(hash));
  if (kept.length === objects.length) {
    return null;
  }
  return Buffer.concat([Buffer.from(MAGIC), ...kept.map(({ bytes }) => bytes)]);
}

/** Name of the file of linker arguments, in the products directory. */
const FRAMEWORKS = "crosstive-package-frameworks.txt";

/** Whether a framework's binary is a static library, in one slice or several. */
function isStatic(binary) {
  let at = 0;
  // A universal binary starts with a table of its slices; the first is enough.
  if (binary.length >= 20 && binary.readUInt32BE(0) === 0xcafebabe) {
    at = binary.readUInt32BE(16);
  }
  return binary.toString("latin1", at, at + MAGIC.length) === MAGIC;
}

/** Linker arguments for the static frameworks directly in `directory`. */
function frameworkArguments(directory) {
  return (
    fs
      .readdirSync(directory)
      .filter((name) => name.endsWith(".framework"))
      .map((name) => path.basename(name, ".framework"))
      // CocoaPods' own framework, which an app without `use_frameworks!` may
      // still have from an earlier build.
      .filter((name) => !name.startsWith("Pods_"))
      .filter((name) => {
        const binary = path.join(directory, `${name}.framework`, name);
        return fs.existsSync(binary) && isStatic(fs.readFileSync(binary));
      })
      .sort()
      .map((name) => `-framework ${name}\n`)
      .join("")
  );
}

/**
 * Removes every signature file, in `directory` or a directory in it, that an
 * earlier one has the name and the bytes of. Returns the paths removed.
 */
function keepOneSignature(directory) {
  const places = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(directory, entry.name))
    .sort();
  const kept = new Map();
  const removed = [];
  for (const place of [directory, ...places]) {
    for (const name of fs.readdirSync(place).sort()) {
      if (!name.endsWith(".signature")) {
        continue;
      }
      const file = path.join(place, name);
      const bytes = fs.readFileSync(file);
      if (!kept.has(name)) {
        kept.set(name, bytes);
      } else if (kept.get(name).equals(bytes)) {
        fs.rmSync(file);
        removed.push(file);
      }
    }
  }
  return removed;
}

function run(tool, args) {
  const result = spawnSync("xcrun", [tool, ...args], {
    encoding: "utf8",
    // `ranlib` then writes no time, so the same members give the same bytes.
    env: { ...process.env, ZERO_AR_DATE: "1" },
  });
  if (result.status !== 0) {
    throw new Error(`${tool} ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout;
}

/** Name of the directory of the libraries the app links, in the products directory. */
const LINKED = "crosstive-linked-libraries";

/** Writes `bytes` to `file` in one step, unless it already holds them. */
function writeChanged(file, bytes) {
  if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) {
    return false;
  }
  const partial = `${file}.${process.pid}.partial`;
  fs.writeFileSync(partial, bytes);
  fs.renameSync(partial, file);
  return true;
}

/**
 * Writes into `output` a copy of each of `libraries` without the object
 * files an earlier one, by name, holds, and removes every other file there.
 * A copy that already has the right bytes is left as it is, so nothing
 * links again.
 */
function linkPackagesOnce(libraries, output) {
  const byName = new Map(
    libraries.map((library) => [path.basename(library), library]),
  );
  if (byName.size !== libraries.length) {
    throw new Error("two libraries have the same name");
  }
  fs.mkdirSync(output, { recursive: true });
  for (const name of fs.readdirSync(output)) {
    if (!byName.has(name)) {
      fs.rmSync(path.join(output, name), { recursive: true, force: true });
    }
  }
  // Per architecture: the object files the libraries so far hold.
  const seen = new Map();
  const scratch = fs.mkdtempSync(path.join(output, ".slices-"));
  try {
    for (const name of [...byName.keys()].sort()) {
      const library = byName.get(name);
      if (!fs.existsSync(library)) {
        throw new Error(`${library} is not built`);
      }
      const slices = run("lipo", ["-archs", library]).trim().split(/\s+/);
      const thinned = slices.map((arch) => {
        const slice = path.join(scratch, `${arch}-${name}`);
        if (slices.length === 1) {
          fs.copyFileSync(library, slice);
        } else {
          run("lipo", [library, "-thin", arch, "-output", slice]);
        }
        if (!seen.has(arch)) {
          seen.set(arch, new Set());
        }
        const rest = withoutSeen(fs.readFileSync(slice), seen.get(arch));
        if (rest !== null) {
          fs.writeFileSync(slice, rest);
          run("ranlib", [slice]);
        }
        return { slice, changed: rest !== null };
      });
      let linked = library;
      if (thinned.some(({ changed }) => changed)) {
        linked = thinned[0].slice;
        if (slices.length > 1) {
          linked = path.join(scratch, name);
          const inputs = thinned.map(({ slice }) => slice);
          run("lipo", ["-create", ...inputs, "-output", linked]);
        }
      }
      const written = writeChanged(
        path.join(output, name),
        fs.readFileSync(linked),
      );
      if (written && linked !== library) {
        console.log(`${name}: left the Swift packages to an earlier library.`);
      }
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = {
  frameworkArguments,
  keepOneSignature,
  linkPackagesOnce,
  members,
  withoutSeen,
};

if (require.main === module) {
  try {
    const [directory, list] = process.argv.slice(2);
    const libraries = fs
      .readFileSync(list, "utf8")
      .split("\n")
      .filter((line) => line !== "");
    linkPackagesOnce(libraries, path.join(directory, LINKED));
    writeChanged(
      path.join(directory, FRAMEWORKS),
      Buffer.from(frameworkArguments(directory)),
    );
    // What Xcode sets for an archive.
    if (process.env.ACTION === "install") {
      keepOneSignature(directory);
    }
  } catch (error) {
    // Xcode shows a line that starts with `error:` as an issue.
    console.error(
      `error: Crosstive could not prepare the libraries: ${error.message}`,
    );
    process.exit(1);
  }
}
