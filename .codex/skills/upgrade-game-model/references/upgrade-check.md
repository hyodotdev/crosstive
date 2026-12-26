# Version Check

Find what has to move before looking for bugs. Read the vendor's own release
notes and migration guides since the version in the repository. A search summary
or memory is not a source.

## Versions

| Upstream                                             | Declared in                                                                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| React Native, React, screens, safe area, Metro       | `packages/template/app/package.json`, the peers of `packages/core`, `router`, and `ui`, and `apps/*/package.json`                  |
| react-native-tvos                                    | `apps/example/package.json` and the tvOS message of the CLI                                                                        |
| React Native's Swift package project                 | `packages/template/native/ios-swiftpm`; `packages/template/README.md` says how it is made again                                    |
| Xcode, iOS and tvOS SDK, Swift                       | `doctor.rs` and `build_rust.rs` in `crates/crosstive-cli/src/commands`, `packages/core/ios/Package.swift`, the template's projects |
| Android SDK, NDK, Kotlin, Gradle                     | `packages/template/native/android`                                                                                                 |
| Vendor SDKs of a module                              | `crosstive-module.json` (Swift packages) and `android/dependencies.gradle` in `modules/<name>`                                     |
| Rust, crates                                         | `rust-toolchain.toml`, `Cargo.toml`, `Cargo.lock`                                                                                  |
| Bun, Node, Vite, Prettier, Reanimated, Shopify lists | `package.json` files and `bun.lock`                                                                                                |
| GitHub Actions                                       | `.github/workflows`, each pinned to a commit with its version beside it                                                            |

Read the comment and the ADR beside a held version before raising it: it names
what blocks the upgrade. Check whether that is still true, and remove the hold
when it is not.

For each upstream record the current version, the latest stable one, what it
breaks, store deadlines, and one decision:

- **Take it** when apps keep their minimum versions and every check passes.
  Change the pin, lockfiles, template, golden files, examples, and pages
  together.
- **Ask first** when it raises the minimum iOS, Android, Xcode, or React Native
  version of an app, or is a new major of a package an app sees. Prepare the
  upgrade note.
- **Hold it** when something upstream blocks it. Name the blocker beside the
  pin.

Prove a taken upgrade with a new app outside the workspace, built from empty
caches. A vendor SDK also needs its module's device checks.

## New Platform APIs

For each new iOS, Android, and browser release, look at every module that wraps
the area:

1. New: an ability the module cannot express yet.
2. Changed: a meaning, default, or permission that makes a type or page wrong.
3. Deprecated: a call the module still makes. Use the current API, and keep the
   old one only for a system version it still supports.
4. Missing in part: a member that one platform does not wire through.
   `bun run audit:parity` checks names, not behavior, so read the code.

Correct pages, comments, and unwired members in the pass. A new or changed member
is a proposal under the
[Design Gate](../../../../knowledge/internal/02-architecture.md#public-contract-design-gate),
with the vendor's page, the exact spec change, and a call example.

## Report

One table: upstream, current, latest, decision. Under it the proposals that wait
for Hyo, most useful first.
