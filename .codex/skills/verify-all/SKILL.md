---
name: verify-all
description: Run the full crosstive monorepo health check. Use before committing or opening a PR, or when the user asks to verify everything, run all checks, or confirm the repository is healthy.
---

# Verify All

Run every check below from the repository root and report each command with
its real result. A check that could not run is `BLOCKED (unverified)`, never
passed. Rules for what each check protects are in `AGENTS.md` and
`knowledge/internal/`; this file only lists the commands.

## Checks On Any Machine

```bash
set -euo pipefail

bun install --frozen-lockfile
(cd apps/example && bun install --frozen-lockfile)

# Repository shape, agent wiring, versions
bun run audit:layout
bun run audit:agents
bun run audit:versions

# Specs, generated output, modules
bun run generate:check
bun run audit:spec-semver
bun run audit:parity

# Formatting, Rust lint, and every test that needs no device
bun run lint
bun run test
(cd packages/conformance && bun run typecheck)
(cd scripts/agent && bun run typecheck)

# The example app and its native projects
(cd apps/example && bun run typecheck)
bun run native:check

# Docs: names and links, then the site itself
bun run audit:docs
bun run docs:typecheck
bun run docs:build

# Compiled agent context and llms files are current
(cd scripts/agent && bun run compile:ai --check)
```

`bun run lint` wraps `cargo fmt`, `cargo clippy`, and Prettier. `bun run test`
wraps `cargo test` and the script, launcher, docs library, compiler, and
conformance runner tests.

## Native Runtime Checks

```bash
bun run lint:swift     # swift-format, from the Swift toolchain
bun run test:ios       # Swift runtime unit tests; needs Xcode
bun run lint:kotlin    # needs ktlint on PATH
bun run test:android   # Kotlin runtime unit tests on the JVM; needs the Android SDK
```

The lints cover hand-written Swift and Kotlin: the runtimes and the modules'
`ios/` and `android/` directories. Generated code is not linted.

## Device Checks

These build `apps/example` in release mode and run every fixture check and
conformance suite on a device or in a browser. They need Xcode or the Android
SDK, and a booted simulator or a connected device. Build the Rust libraries
first.

```bash
bun run build:rust --platform ios --platform tvos --platform android --platform web --android-abi arm64-v8a
cd apps/example
bun run check:ios <simulator-udid>
bun run check:android <adb-serial>
bun run check:tvos <apple-tv-simulator-udid>
bun run check:web
```

A `BLOCKED` conformance line is a case the device could not arrange; report
it as blocked. [`apps/example/README.md`](../../../apps/example/README.md)
lists what each script arranges.

## What Has No Check

The Kotlin files that need a running app (`Crosstive.kt`, `Bridge.kt`, a
module's implementation) have no unit test; the device checks are what runs
that code. Add each new check to this file in the change that implements it.

## Report

List every command, pass or fail, with the failing output. Then list what the
local environment blocked.
