#!/usr/bin/env node
"use strict";

// Xcode puts a Swift package into the static library of every pod that uses
// it, so an app with two such pods links the package twice and fails with
// duplicate symbols. The generated iOS project runs this before it links:
// `node link-packages-once.js <products directory>`. Of the object files two
// libraries both hold, only the first library, by name, keeps its copy.
//
// A package's binary framework is in no pod's library, so the script also
// lists the static frameworks of the directory in `FRAMEWORKS`, a file of
// linker arguments the app's link reads.

const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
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
  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".framework"))
    .map((name) => path.basename(name, ".framework"))
    .filter((name) => {
      const binary = path.join(directory, `${name}.framework`, name);
      return fs.existsSync(binary) && isStatic(fs.readFileSync(binary));
    })
    .sort()
    .map((name) => `-framework ${name}\n`)
    .join("");
}

function run(tool, args) {
  const result = spawnSync("xcrun", [tool, ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${tool} ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout;
}

/** Rewrites the libraries in `directory` that repeat an earlier one's object files. */
function linkPackagesOnce(directory) {
  const libraries = fs
    .readdirSync(directory)
    .filter((name) => /^lib.*\.a$/.test(name))
    .sort();
  // Per architecture: the object files the libraries so far hold.
  const seen = new Map();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-link-"));
  try {
    for (const name of libraries) {
      const library = path.join(directory, name);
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
      if (!thinned.some(({ changed }) => changed)) {
        continue;
      }
      if (slices.length === 1) {
        fs.copyFileSync(thinned[0].slice, library);
      } else {
        const inputs = thinned.map(({ slice }) => slice);
        run("lipo", ["-create", ...inputs, "-output", library]);
      }
      console.log(`${name}: left the Swift packages to an earlier library.`);
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { frameworkArguments, members, withoutSeen };

if (require.main === module) {
  try {
    const directory = process.argv[2];
    linkPackagesOnce(directory);
    fs.writeFileSync(
      path.join(directory, FRAMEWORKS),
      frameworkArguments(directory),
    );
  } catch (error) {
    // Xcode shows a line that starts with `error:` as an issue.
    console.error(
      `error: Crosstive could not prepare the libraries: ${error.message}`,
    );
    process.exit(1);
  }
}
