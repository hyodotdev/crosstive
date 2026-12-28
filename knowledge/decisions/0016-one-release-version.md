# 0016: One version for the runtime, the CLI, and every module

## Status

Accepted. Hyo asked on 2026-12-09 to apply what fits from .NET MAUI; this is
that change. The `crosstive add` command is a public contract and is part of
the same review. [ADR 0035](0035-a-package-is-released-alone.md) later let a module
or a library be released alone, which replaces points 1 and 2 for those packages.

## Context

.NET MAUI ships its platform APIs with the framework at the framework's
version: an app picks APIs, never their versions. Expo does the same with an
SDK version and `expo install`, which picks the module version that matches
the SDK.

Crosstive released the runtime, the CLI, and each module at its own version.
A module's peer dependency named the one runtime version it was generated
for, so every runtime release already had to release every module, and the
release script enforced it. Separate versions added a compatibility question
for app developers without allowing anything the coupling did not already
forbid. With every module official
([ADR 0015](0015-one-official-module-set.md)), nothing is released apart
from the rest.

## Decision

1. **One version.** `crosstive` in `crosstive-versions.json` is the version
   of the runtime crates, the npm package `crosstive`, the CLI binary
   packages, the agent plugin, and every module. `spec` stays separate: it
   is the spec format, which no package carries.
2. **One release.** `scripts/release.mjs` takes `--bump` and publishes every
   implemented module with the runtime and the CLI. A module still at its
   spec carries the version but is not published.
3. **One tag.** A release is tagged `v<version>`, and podspecs name it as
   their source. A release card has one `version` and lists its packages.
4. **`crosstive add <modules...>` installs modules.** It writes each official
   module into `package.json` at the version of the app's `crosstive`, adds
   `crosstive` when it is missing, and prints the install and `prebuild`
   steps. The CLI knows the official modules of its version; `build.rs`
   embeds them.
5. **Modules stay separate packages.** React Native autolinking links only
   the installed packages, so an app carries the native code and the
   permissions of the modules it chose, and nothing else.

## Consequences

- App developers choose modules, not versions. `doctor` reports a module at
  another version as `modules/runtime-version-mismatch` and names
  `crosstive add` as the fix.
- Every release republishes every module, even one that did not change.
- A fix to one module waits for, or makes, a release of everything.
- The release script, the version audit, and the release cards are simpler:
  there is no compatibility rule between versions left to check.

## Alternatives

- **One npm package holding every module**, as MAUI holds its APIs. Fewer
  packages, but autolinking would link every module's native code, so the
  podspec, Gradle, and CMake files would need their own module selection,
  and an app would carry the permissions of modules it never calls.
- **Separate versions with a compatibility table**, as before. Lets one
  module ship alone, at the cost of a table every app developer and agent
  has to consult.
