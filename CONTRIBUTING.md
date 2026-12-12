# Contributing to Crosstive

Thanks for helping. Open an [issue](https://github.com/hyodotdev/crosstive/issues)
for a bug. For a new or changed public API, open an issue describing the shape
first so it is agreed before you build it; see
[Changing a Public Contract](#changing-a-public-contract). Small fixes can go
straight to a pull request.

No API is stable before 1.0. The table below lists the
checks each area runs.

## What You Need For Your Change

Install the toolchain for the area you touch and run its checks. A pull
request is reviewed against the same commands.

| Change                                                      | Toolchain                        | Checks                                                                                                     |
| ----------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Rust crates (`crates/`, `modules/*/spec`, `modules/*/rust`) | Rust 1.100.1                     | `cargo fmt --check && cargo clippy --workspace -- -D warnings && cargo test --workspace`                   |
| Module spec or generator                                    | Rust 1.100.1, Bun                | `bun run generate && bun run generate:check && bun run audit:spec-semver`                                  |
| TypeScript packages                                         | Bun                              | `bun run lint && bun run test`                                                                             |
| iOS runtime, the generator, or a module's Swift             | Xcode, CocoaPods                 | `bun run lint:swift && bun run test:ios`, then `bun run check:ios <simulator-udid>` in `apps/example`      |
| Android runtime, the generator, or a module's Kotlin        | JDK, Android SDK and NDK, ktlint | `bun run lint:kotlin && bun run test:android`, then `bun run check:android <adb-serial>` in `apps/example` |
| Docs site (`packages/docs`)                                 | Bun                              | Docs build, then `bun run audit:docs` from the root                                                        |
| Directory added, moved, or removed                          | Bun                              | `bun run audit:layout`                                                                                     |
| `knowledge/`                                                | Bun                              | `cd scripts/agent && bun run compile:ai`                                                                   |

Bun is pinned to 1.4.5 by the root `package.json` `packageManager` field, and
Rust to 1.100.1 by `rust-toolchain.toml`. The pre-commit hook enforces the Bun
pin when you change dependencies. Root scripts need Node.js 22 or later.

On Windows, Rust builds with Microsoft's linker: install Visual Studio 2022
Build Tools with the "Desktop development with C++" workload and a Windows
SDK, and make MSVC rustup's default host with
`rustup set default-host x86_64-pc-windows-msvc` before the first build.

```bash
git clone https://github.com/hyodotdev/crosstive.git
cd crosstive
bun install
```

App developers who only consume crosstive do not need Rust; contributors who
change Rust code or the generator do.

## Adding a Module

Every Crosstive module lives in `modules/` and is published as
`@crosstive/<name>`; there are no third-party Crosstive modules. To add one,
pick it from the planned catalog in [`modules/README.md`](modules/README.md)
or open an issue, then follow
[Write a thin module](https://crosstive.hyo.dev/guides/thin-module) or
[Write a thick module](https://crosstive.hyo.dev/guides/thick-module) in a
clone of this repository. The spec is reviewed before the implementation, as
below.

## Changing a Module Spec

1. Edit the Rust spec under `modules/<name>/spec/`. The spec crate holds
   declarations only.
2. Run `bun run generate` from the root. It rewrites every generated language
   and syncs every target in one step.
3. Commit the spec change by itself and get it approved before implementing
   it. See the [module workflow](knowledge/internal/04-modules.md#workflow).
4. Wire the change through every layer with the
   [Module Parity Checklist](knowledge/internal/04-modules.md#module-parity-checklist),
   then run `bun run audit:parity`.

Never edit generated files by hand; the list is in
[AGENTS.md](AGENTS.md#auto-generated-files-do-not-edit).

## Changing a Public Contract

Rust public types, traits, and attributes; CLI commands and flags;
configuration file formats; generated TypeScript API shapes; and package entry
points are public contracts. Open the change as a draft PR and describe the
problem, the alternatives, the exact signatures with a call example, failure
behavior, affected packages, and the compatibility plan. Hyo reviews every such
change; passing checks is not approval. See the
[Public Contract Design Gate](knowledge/internal/02-architecture.md#public-contract-design-gate).

## Opening a Pull Request

- Fork, branch from `main`, and keep one change per PR.
- Write in English. Commit messages read `feat(codegen): add kotlin plugin`;
  scopes are listed in
  [Git Commit Message Format](knowledge/internal/06-git-deployment.md#git-commit-message-format).
- Say what changed and why in a few short paragraphs.
- Do not bump versions. A release sets them.
- Skip the release-notes card. The maintainer adds it on outside PRs.

Maintainers: releases, versioning, and deployment are in
[`knowledge/internal/06-git-deployment.md`](knowledge/internal/06-git-deployment.md).
