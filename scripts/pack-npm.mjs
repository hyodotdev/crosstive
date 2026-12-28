#!/usr/bin/env node

// Builds the npm tarballs of everything Crosstive publishes, without
// publishing: the CLI binary package for each requested target, the
// `crosstive` runtime package, the router, the components, and every implemented
// module.
//
// Usage: node scripts/pack-npm.mjs --out <dir> [--target <name>]...
//        node scripts/pack-npm.mjs --out <dir> --plan <file>
// With no --target, the CLI is built for this machine only. Target names are
// in packages/cli-binaries/targets.json. With the plan of scripts/release.mjs,
// it packs what the plan publishes and nothing else.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { LIBRARIES } from "./audit-versions.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Every CLI target: its npm name suffix, Rust target, and npm `os`/`cpu`. */
export function targets(root = repositoryRoot) {
  return readJson(path.join(root, "packages/cli-binaries/targets.json"));
}

/** npm name of the package that carries the binary for `target`. */
export const cliPackageName = (target) => `@crosstive/cli-${target.name}`;

/** File name of the binary inside a target's package. */
export const binaryName = (target) =>
  target.os === "win32" ? "crosstive.exe" : "crosstive";

/**
 * Cargo arguments that build `target` on `host`. Cargo links the host's own
 * target and either Apple architecture itself; any other Linux target needs
 * cargo-zigbuild and Windows needs cargo-xwin, which bring the linker and
 * libraries the host lacks.
 */
export function buildArguments(
  target,
  host = { os: process.platform, cpu: process.arch },
) {
  const native =
    target.os === host.os &&
    (target.os === "darwin" || target.cpu === host.cpu);
  if (native) return ["build"];
  if (target.os === "linux") return ["zigbuild"];
  if (target.os === "win32") return ["xwin", "build"];
  throw new Error(`${target.name} cannot be built on ${host.os}`);
}

/** `package.json` of the binary package for `target`. */
export function cliPackage(target, version) {
  return {
    name: cliPackageName(target),
    version,
    description: `The crosstive command line tool for ${target.label}.`,
    license: "MIT",
    author: "hyodotdev",
    homepage: "https://github.com/hyodotdev/crosstive",
    repository: {
      type: "git",
      url: "git+https://github.com/hyodotdev/crosstive.git",
      directory: "packages/cli-binaries",
    },
    os: [target.os],
    cpu: [target.cpu],
    files: ["bin", "THIRD_PARTY_NOTICES.md"],
  };
}

/**
 * Problems with how the `crosstive` package names its binary packages. npm
 * installs the one that matches the machine from `optionalDependencies`.
 */
export function auditLauncher(root = repositoryRoot) {
  const version = readJson(
    path.join(root, "crosstive-versions.json"),
  ).crosstive;
  const core = readJson(path.join(root, "packages/core/package.json"));
  const expected = Object.fromEntries(
    targets(root).map((target) => [cliPackageName(target), version]),
  );
  const actual = core.optionalDependencies ?? {};
  return JSON.stringify(actual) === JSON.stringify(expected)
    ? []
    : [
        `packages/core/package.json "optionalDependencies" must be ${JSON.stringify(expected)}`,
      ];
}

/**
 * Cargo `--config` that writes `cargo/` for the Cargo home in the source paths
 * a binary built for `rustTarget` keeps for panic messages. It sets the
 * target's flags, not `build.rustflags`: cargo-xwin exports its own target
 * flags, which Cargo merges with these but uses in place of `build.rustflags`.
 * `crosstive build-rust` remaps the same prefix.
 */
export function remapCargoHome(
  rustTarget,
  env = process.env,
  home = os.homedir(),
) {
  const cargoHome = env.CARGO_HOME ?? path.join(home, ".cargo");
  return `target.${rustTarget}.rustflags=[${JSON.stringify(`--remap-path-prefix=${cargoHome}=cargo`)}]`;
}

/** Files under `directory` that contain `text`, relative to it. */
export function filesContaining(directory, text) {
  const needle = Buffer.from(text);
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => fs.readFileSync(file).includes(needle))
    .map((file) => path.relative(directory, file));
}

/**
 * The notices a package owes for the crates compiled into its binaries: each
 * crate outside the workspace that `root` reaches through normal
 * dependencies, with its license files. `metadata` is `cargo metadata` output
 * for `root`'s manifest.
 */
export function thirdPartyNotices(metadata) {
  const packages = new Map(metadata.packages.map((item) => [item.id, item]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const reached = new Set();
  const visit = (id) => {
    if (reached.has(id)) return;
    reached.add(id);
    for (const dependency of nodes.get(id).deps) {
      if (dependency.dep_kinds.some((kind) => kind.kind === null)) {
        visit(dependency.pkg);
      }
    }
  };
  visit(metadata.resolve.root);
  const crates = [...reached]
    .map((id) => packages.get(id))
    .filter((item) => item.source !== null)
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
    );
  const sections = crates.map((item) => {
    const directory = path.dirname(item.manifest_path);
    const texts = fs
      .readdirSync(directory)
      .filter((name) => /^(licen[cs]e|copying|notice)/i.test(name))
      .sort()
      .map((name) =>
        fs.readFileSync(path.join(directory, name), "utf8").trim(),
      );
    const body =
      texts.length > 0
        ? texts.join("\n\n---\n\n")
        : `The crate ships no license file. Its source: ${item.repository ?? `https://crates.io/crates/${item.name}`}`;
    return `## ${item.name} ${item.version}\n\nLicense: ${item.license ?? "see below"}\n\n\`\`\`text\n${body}\n\`\`\`\n`;
  });
  return `# Third-party notices\n\nThe binaries in this package contain these Rust crates.\n\n${sections.join("\n")}`;
}

/** The notice for the app template the CLI carries, for its notices file. */
export function templateNotice(root = repositoryRoot) {
  const license = fs.readFileSync(
    path.join(root, "packages/template/LICENSE-react-native-template"),
    "utf8",
  );
  return `\n## @react-native-community/template\n\nThe app template in the binary is based on it.\n\nLicense: MIT\n\n\`\`\`text\n${license.trim()}\n\`\`\`\n`;
}

/** Prebuilt libraries a Rust module's package lacks, as messages. */
export function missingLibraries(moduleRoot, ir, androidAbis) {
  const dist = path.join(moduleRoot, "rust/dist");
  const has = (directory, extension) =>
    fs.existsSync(directory) &&
    fs.readdirSync(directory).some((name) => name.endsWith(extension));
  const missing = [];
  if (ir.platforms.includes("ios") && !has(dist, ".xcframework")) {
    missing.push("rust/dist/*.xcframework");
  }
  if (ir.platforms.includes("android")) {
    for (const abi of androidAbis) {
      if (!has(path.join(dist, "android", abi), ".a")) {
        missing.push(`rust/dist/android/${abi}/*.a`);
      }
    }
  }
  return missing;
}

function parseArguments(argv) {
  const options = { out: null, plan: null, targets: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1];
    if (argv[index] === "--out" && value) options.out = value;
    else if (argv[index] === "--plan" && value) options.plan = value;
    else if (argv[index] === "--target" && value) options.targets.push(value);
    else throw new Error(`Unknown argument ${argv[index]}`);
    index += 1;
  }
  if (!options.out) throw new Error("--out <dir> is required");
  return options;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const out = path.resolve(options.out);
  fs.mkdirSync(out, { recursive: true });
  const run = (command, args, cwd = repositoryRoot) =>
    execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });
  /** Copies the package in `directory` to a stage directory and returns it. */
  const copy = (directory) => {
    const stage = path.join(out, "stage", path.basename(directory));
    fs.rmSync(stage, { recursive: true, force: true });
    fs.cpSync(directory, stage, {
      recursive: true,
      filter: (source) => path.basename(source) !== "node_modules",
    });
    return stage;
  };
  /**
   * Packs the staged package with the repository's license, which npm does
   * not take from outside a package, and returns the tarball's path. Fails
   * when a file names this machine's home directory.
   */
  const pack = (stage) => {
    fs.copyFileSync(
      path.join(repositoryRoot, "LICENSE"),
      path.join(stage, "LICENSE"),
    );
    const [packed] = JSON.parse(
      run("npm", ["pack", "--json", "--pack-destination", out], stage),
    );
    const tarball = path.join(out, packed.filename);
    const unpacked = path.join(out, "stage", `${packed.filename}.contents`);
    fs.mkdirSync(unpacked, { recursive: true });
    run("tar", ["-xzf", tarball, "-C", unpacked]);
    const leaks = filesContaining(unpacked, os.homedir());
    if (leaks.length > 0) {
      throw new Error(
        `${packed.filename} names ${os.homedir()} in ${leaks.join(", ")}`,
      );
    }
    return tarball;
  };

  /** Writes the notices for the crate at `manifest` to `file`. */
  const writeNotices = (manifest, file) => {
    const metadata = JSON.parse(
      run("cargo", [
        "metadata",
        "--format-version",
        "1",
        "--locked",
        "--manifest-path",
        manifest,
      ]),
    );
    fs.writeFileSync(file, thirdPartyNotices(metadata));
  };

  const problems = auditLauncher();
  if (problems.length > 0) throw new Error(problems.join("\n"));

  const versions = readJson(
    path.join(repositoryRoot, "crosstive-versions.json"),
  );
  const cargoTargetDir = path.resolve(
    repositoryRoot,
    process.env.CARGO_TARGET_DIR ?? "target",
  );
  const host = `${process.platform}-${process.arch}`;
  // A plan packs what it publishes; without one, everything for this machine.
  const planned =
    options.plan &&
    new Set(
      readJson(path.resolve(options.plan)).publish.map((one) => one.name),
    );
  const packs = (directory) =>
    !planned ||
    planned.has(
      readJson(path.join(repositoryRoot, directory, "package.json")).name,
    );
  const requested = planned
    ? targets()
        .filter((target) => planned.has(cliPackageName(target)))
        .map((target) => target.name)
    : options.targets.length > 0
      ? options.targets
      : [host];
  const tarballs = [];
  let hostBinary = null;
  for (const name of requested) {
    const target = targets().find((candidate) => candidate.name === name);
    if (!target) throw new Error(`Unknown target ${name}`);
    console.error(`Building the CLI for ${name}`);
    run("rustup", ["target", "add", target.rustTarget]);
    run("cargo", [
      ...buildArguments(target),
      "--release",
      "--locked",
      "-p",
      "crosstive-cli",
      "--target",
      target.rustTarget,
      "--config",
      remapCargoHome(target.rustTarget),
    ]);
    const built = path.join(
      cargoTargetDir,
      target.rustTarget,
      "release",
      binaryName(target),
    );
    const stage = path.join(out, "stage", `cli-${name}`);
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(path.join(stage, "bin"), { recursive: true });
    fs.copyFileSync(built, path.join(stage, "bin", binaryName(target)));
    fs.writeFileSync(
      path.join(stage, "package.json"),
      `${JSON.stringify(cliPackage(target, versions.crosstive), null, 2)}\n`,
    );
    fs.writeFileSync(
      path.join(stage, "README.md"),
      `# ${cliPackageName(target)}\n\nThe \`crosstive\` command line tool for ${target.label}. Install \`crosstive\` instead; it selects this package for your machine.\n`,
    );
    writeNotices(
      path.join(repositoryRoot, "crates/crosstive-cli/Cargo.toml"),
      path.join(stage, "THIRD_PARTY_NOTICES.md"),
    );
    fs.appendFileSync(
      path.join(stage, "THIRD_PARTY_NOTICES.md"),
      templateNotice(),
    );
    tarballs.push(pack(stage));
    if (name === host) hostBinary = built;
  }

  for (const directory of ["packages/core", ...LIBRARIES].filter(packs)) {
    tarballs.push(pack(copy(path.join(repositoryRoot, directory))));
  }

  // The CLI knows which Android ABIs a Rust module is built for.
  const androidAbis = () => {
    const cli =
      hostBinary ??
      path.join(cargoTargetDir, "debug", binaryName({ os: process.platform }));
    const schema = JSON.parse(run(cli, ["schema", "build-rust", "--json"]));
    return schema.data.properties.androidAbi.items.enum;
  };
  const modulesRoot = path.join(repositoryRoot, "modules");
  for (const entry of fs.readdirSync(modulesRoot, { withFileTypes: true })) {
    const moduleRoot = path.join(modulesRoot, entry.name);
    const declaration = path.join(moduleRoot, "crosstive-module.json");
    if (!entry.isDirectory() || !fs.existsSync(declaration)) continue;
    if (readJson(declaration).status !== "implemented") {
      console.error(
        `Skipping modules/${entry.name}: its status is not implemented`,
      );
      continue;
    }
    if (!packs(`modules/${entry.name}`)) continue;
    const ir = readJson(path.join(moduleRoot, "spec.ir.json"));
    const missing =
      ir.kind === "rust" ? missingLibraries(moduleRoot, ir, androidAbis()) : [];
    if (missing.length > 0) {
      throw new Error(
        `modules/${entry.name} lacks ${missing.join(", ")}. Run \`bun run build:rust\`.`,
      );
    }
    const stage = copy(moduleRoot);
    if (ir.kind === "rust") {
      writeNotices(
        path.join(moduleRoot, "rust/Cargo.toml"),
        path.join(stage, "rust/dist/THIRD_PARTY_NOTICES.md"),
      );
    }
    tarballs.push(pack(stage));
  }

  fs.rmSync(path.join(out, "stage"), { recursive: true, force: true });
  console.log(JSON.stringify({ tarballs }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
