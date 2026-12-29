# CLI Conventions

> **Priority: MANDATORY**
> Every `crosstive` command follows these conventions.

Every command below exists. Commands, flags, exit codes, error codes, finding
IDs, `--json` shapes, and the `crosstive.json` format are public contracts.
Hyo approved them on 2026-12-08; a change goes through the
[Public Contract Design Gate](./02-architecture.md#public-contract-design-gate).

The [CLI README](../../crates/crosstive-cli/README.md) is the reference: every
command, flag, exit code, error code, and finding ID. This document holds the
rules a new command or flag must follow.

## Ownership and Distribution

- The implementation is Rust: `crates/crosstive-cli`.
- `src/cli.rs` holds one table, `COMMANDS`: each command's words, arguments,
  and flags. Parsing, `--help`, and `crosstive schema` all read it. Add a
  command or flag there and nowhere else.
- Each OS/architecture binary is published as `@crosstive/cli-<os>-<arch>`.
  `packages/cli-binaries/targets.json` is the list of targets: macOS arm64 and
  x64, Linux x64 and arm64 (musl), Windows x64. `scripts/pack-npm.mjs` builds
  each package from that table; no `package.json` is checked in for them.
- The npm `crosstive` package (`packages/core`) holds a thin Node launcher,
  `bin/crosstive.js`, and lists every binary package in
  `optionalDependencies`, so the package manager installs only the one that
  matches the machine.
- `npx crosstive ...` works on a machine with no Rust toolchain.
- The app template (`packages/template`) is compiled into the binary, so
  `create` and `add` use the network only to look up versions in npm, and a
  build uses none until it starts a tool.

## Commands (First Scope)

| Command                             | Does                                                                                                                                                                                                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crosstive create <dir>`            | Creates a React Native app from the template (New Architecture, crosstive runtime). Installs nothing. `--template`, `--package-manager`, `--yes`                                                                                                                                                              |
| `crosstive build <platform>`        | Builds the app for `android`, `ios`, `tvos`, or `web`: writes the native project from `crosstive.json` and the installed modules, resolves the native libraries, and compiles with the platform's tool; an argument or flag it does not have goes to that tool. `--no-compile`, `--check`, `--clean`, `--yes` |
| `crosstive run <platform>`          | Does what `build` does up to the compiler for `ios` or `android`, then starts React Native's `run-ios` or `run-android`; a flag it does not have goes to them                                                                                                                                                 |
| `crosstive add <modules...>`        | Writes official modules into `package.json`, each at the newest version on npm built for the app's `crosstive`; adds `crosstive` when missing                                                                                                                                                                 |
| `crosstive modules list`            | Lists installed crosstive modules: kind, version, status, what each requires per platform                                                                                                                                                                                                                     |
| `crosstive module new <name>`       | Scaffolds a module. `--kind rust\|platform`. Spec crate, Rust or Swift/Kotlin skeleton, test, README, `AGENTS.md`, conformance suite                                                                                                                                                                          |
| `crosstive generate`                | For module authors: Rust spec → generated outputs. `--check`                                                                                                                                                                                                                                                  |
| `crosstive build-rust`              | For authors of rust-kind modules: builds each module's prebuilt libraries into `rust/dist/`, adding the Rust targets they need with `rustup`. `--module <name>`, `--platform ios\|android\|web`, `--android-abi <abi>`; all repeat                                                                            |
| `crosstive doctor`                  | Checks the local environment and project                                                                                                                                                                                                                                                                      |
| `crosstive init --role <role>`      | Prints a Markdown brief for an AI coding agent to stdout. Creates no file. Roles: `app`, `module-author`                                                                                                                                                                                                      |
| `crosstive schema [command] --json` | Prints each command's input JSON Schema, the `crosstive.json` schema (`schema config`), and the exit code, error code, and finding ID tables, offline                                                                                                                                                         |

Not in scope: `start` and `submit`. Use React Native's own command and the
stores' tools; the docs show how. Adding them is Hyo's decision.

Unlike a brief-only CLI, `create`, `build`, `run`, and `module new` write
files.
`init` and `schema` never do.

## Output

- Human-readable output goes to stdout; progress and guidance go to stderr.
- With `--json`, stdout contains exactly one JSON object and nothing else:

  ```json
  { "ok": true, "data": {} }
  ```

  ```json
  { "ok": false, "error": { "code": "INVALID_USAGE", "message": "..." } }
  ```

- `ok` says whether the command ran to the end, not whether it found
  something. `doctor` with an error finding and a `--check` that found drift
  print `ok: true` with the findings in `data` and exit `1`. `ok: false` means
  the command could not do its work; `error.code` says why.

- `error.code` is a stable `UPPER_SNAKE_CASE` identifier. Scripts match on the
  code; the message is for people and may change. `ERROR_CODES` in
  `src/output.rs` is the list, and a test fails when the README misses one.
- Everything else (prompts, progress, warnings) goes to stderr, so
  `crosstive ... --json | jq` always parses.
- JSON keys are camelCase.

## Exit Codes

The table is fixed in the CLI README and changed only through the Design Gate.

| Code | Meaning                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------- |
| `0`  | Success. For `doctor`: no error-level finding. For `--check`: no change needed                                 |
| `1`  | Failure. For `doctor`: at least one error-level finding. For `--check`: a change would be made or drift exists |
| `2`  | Invalid usage: unknown command or flag, or input that fails its schema                                         |
| `3`  | Confirmation required: a destructive action was requested without `--yes` in a non-interactive run             |

Warnings never change the exit code.

## Non-Interactive Behavior

- The CLI never opens a prompt, with or without a terminal. A value it needs
  comes from a flag; otherwise the command exits `2` and names the flag.
- A destructive action (`build --clean`, or `create` into a non-empty
  directory) never runs without `--yes`; without it the command exits `3`.
- `--check` variants (`build --check`, `generate --check`) write nothing.
- Commands are safe to rerun: a second build with unchanged inputs changes
  no file of the native project.
- Pin the CLI version in CI so the rule set and output stay stable.

## Input

- Flags are kebab-case.
- `crosstive schema [command] --json` returns the JSON Schema of a command's
  input. Property keys are camelCase; `x-flag` gives the flag as typed and
  `x-position` the place of a positional argument. It works offline and is the
  source for the docs flag tables.
- Input is validated before any file is written.

## `crosstive.json` And The Native Project

`crosstive.json` at the app root is the one file an app developer edits to
change a native project's settings; native code and merged files go in the
app's `native/` folder. `crosstive schema config` prints its JSON Schema;
`src/config.rs` owns it. An unknown key is an error, not ignored.

- **Building is one concept; there is no step before it**
  ([ADR 0021](../decisions/0021-build-is-one-step.md)). The native project is
  the first thing `build` and `run` write, never a command of its own. Docs
  and messages say "build the app again" for a change to `crosstive.json`, an
  asset it names, `native/`, or the installed modules, and never name a
  separate step.
- A build owns `ios/`, `android/`, and `web/`, and `tvos/` when the app's
  `react-native` is `npm:react-native-tvos@...`. `tvos/` is the iOS template
  with the Apple TV build settings substituted (`APPLE_TV` in
  `native_project.rs`). It writes
  `.crosstive-native.json` in each: the list of files it wrote. A native
  directory without that record is not touched (`NATIVE_DIR_NOT_MANAGED`).
- A second build rewrites only what changed and removes files it wrote earlier
  that the template no longer has. A file the app added by hand is left alone;
  a hand edit to a written file is overwritten.
- What a module requires comes from its spec (`#[crosstive::requires]`),
  through the `spec.ir.json` it ships. An Android value is a permission and
  becomes a `<uses-permission>`. An iOS value is an Info.plist key whose text
  the app must supply in `ios.infoPlist`; without it a build writes nothing
  and fails with `IOS_INFO_PLIST_KEY_MISSING`. What a module's SDK needs
  (URL schemes, queried schemes, Android values) comes from its
  `crosstive-module.json`; a missing Android value fails with
  `ANDROID_VALUE_MISSING`
  ([ADR 0026](../decisions/0026-modules-declare-sdk-needs.md)).
- Native settings are data: the app icon and start screen, URL schemes,
  orientation, any `Info.plist` and entitlements entry, files copied into the
  bundle or `android/app/`, Android permissions and `<meta-data>`, and Gradle
  plugins ([ADR 0014](../decisions/0014-native-settings-in-crosstive-json.md)).
  A build resizes the images itself and validates every path before it
  writes.
- The app owns `native/`
  ([ADR 0018](../decisions/0018-app-owned-native-folder.md)). A build reads
  it, never writes it, and fails on a file there that nothing would use. Gradle
  merges the manifest, resources, and ProGuard rules and compiles the Kotlin;
  Xcode compiles the Swift. `AppHooks` in it overrides `CrosstiveAppHooks` of
  the template; a new hook point is an added method with a default.
- No code of the app or of a module runs while the native project is written.
- A text value may hold `${env.NAME}`. An unset name is `CONFIG_INVALID`.
- `pod install` edits `project.pbxproj` and `PrivacyInfo.xcprivacy`, so their
  bytes prove nothing. The project attribute `CrosstiveProject` holds a hash
  of what both were rendered from, and drift in these two means that it
  changed. It is not in the record: an app can keep the record in Git without
  `ios/`, and a pull would then vouch for a project that is still the old one.
- An iOS app builds with SwiftPM, and with CocoaPods when
  `ios.packageManager` is `cocoapods` or the app is on react-native-tvos
  ([ADR 0019](../decisions/0019-swiftpm-and-one-run-command.md)).
  `native/ios-swiftpm/` in the template holds the files that differ; they are
  what `react-native spm` writes, so that command changes nothing a build
  wrote.
- `build` and `run` are the commands that start other tools for an app, in
  one order: the native project, then `react-native spm` or `pod install`,
  then the compiler. `build` compiles with React Native's `build-android`,
  `build-ios`, or `bundle`, and with `xcodebuild` for tvOS; `run` with
  `run-ios` or `run-android`. `build --no-compile` stops before the compiler,
  for a build in Xcode or Android Studio; `build --check` starts no tool.
- A build started outside `crosstive` checks the project first
  ([ADR 0022](../decisions/0022-native-project-checks-itself.md)). The Xcode
  project's first build phase and the Gradle task `checkNativeProject` run
  `bin/check-native-project.js` of the `crosstive` package, which runs
  `build <platform> --check --json`: a change stops the build and names
  `build <platform> --no-compile`, and a check that cannot run is a warning.

## Doctor Findings

`doctor` gives developers, agents, and CI the same repeatable checks.

Each finding carries:

| Field                | Meaning                                               |
| -------------------- | ----------------------------------------------------- |
| `id`                 | Stable finding ID. Scripts match on this              |
| `level`              | `error` or `warning`                                  |
| `file`               | The file the finding was read from, when there is one |
| `line`               | Line number, when the check can point at one          |
| `message`            | What is wrong, for people                             |
| `fix`                | How to fix it                                         |
| `expected`, `actual` | Present when the check compares two values            |

`doctor --json` returns `findings`, `errorCount`, `warningCount`, and
`notCheckedLocally`: checks that could not run from this checkout (a missing
native directory, a tool that is not installed), each with the finding `id` it
would have reported and a `reason`. Read `notCheckedLocally` even when the exit
code is `0`.

Required tool versions are read from the installed React Native, not written
into the CLI: `engines.node`, the minimum Xcode in its CocoaPods helpers, the
JDK its Gradle plugin targets, and the NDK the app's `android/build.gradle`
names. A React Native upgrade changes what `doctor` expects with no CLI
release.

### Severity

- **Error**: the checkout proves it. Two files disagree, or a value is wrong
  for its documented use. Errors exit `1`.
- **Warning**: the checkout suggests it but cannot settle it. Warnings exit
  `0`.

### Finding IDs

- Format: `<area>/<kebab-case-problem>`, for example
  `env/xcode-version-unsupported` or `native/config-drift`.
- An ID never changes meaning and is never reused. Retire an ID instead of
  repurposing it.
- `FINDINGS` in `src/commands/doctor.rs` is the list. Every ID is in the CLI
  README with its level and what goes wrong without the check; a test fails
  when one is missing.

### Checks (First Scope)

| Area       | Checks                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| `env`      | Node, Xcode, NDK, JDK, and CocoaPods versions                                                                               |
| `rn`       | New Architecture is enabled                                                                                                 |
| `config`   | `crosstive.json` is valid                                                                                                   |
| `native`   | Native projects match `crosstive.json` and module declarations; a native directory Crosstive did not create                 |
| `modules`  | The runtime is missing or outside a module's range; a required Info.plist key or permission is missing; no prebuilt library |
| `generate` | A spec is invalid; generated outputs differ from the spec (drift)                                                           |

## README

The CLI README states, per command: what it does, what it does **not** do, and
whether it uses the network or writes files. It has separate usage sections for
people, scripts, and CI, the exit code table, and the full finding ID list.

## Tests

Every command has an integration test that runs it in a temporary directory and
checks the real result: created files against golden snapshots, the `--json`
envelope, and the exit code. `doctor` tests break a fixture on purpose and
assert the exact finding ID.
