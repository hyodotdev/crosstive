# 0011: The npm `crosstive` package carries every runtime and the CLI launcher

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

[0009](0009-react-native-packaging.md) left one question open: how an app
installed from npm gets the Swift and Kotlin runtimes that thin modules import.
`apps/example` added them by hand from `packages/ios` and `packages/android`.
The brief also requires `npx crosstive` to work with no Rust toolchain.

Two registries were candidates for the native runtimes:

- **CocoaPods trunk** stopped accepting new pods and versions. The CocoaPods
  blog post "CocoaPods Trunk Read-only Plan" now carries the banner
  "CocoaPods trunk is now read-only". A new pod cannot be published there.
- **Maven Central** works, and adds a second release with its own signing
  keys, coordinates, and a version that must match the npm package.

## Decision

1. **One npm package, `crosstive`, holds all four runtimes**: JavaScript
   (`src/`), C++ headers (`cpp/`), Swift (`ios/Sources`, with
   `CrosstiveRuntime.podspec`), and Kotlin (`android/`, a Gradle library).
   React Native autolinking installs the pod and the Gradle project
   `:crosstive` because the package is an app dependency. Generated module
   build files depend on `CrosstiveRuntime` and `project(':crosstive')`.
   `packages/ios` and `packages/android` no longer exist.
2. **The same package holds the CLI launcher**, `bin/crosstive.js`. It runs
   the binary from `@crosstive/cli-<os>-<arch>`, which the package lists under
   `optionalDependencies`; a package manager installs only the one whose `os`
   and `cpu` match.
3. **`packages/cli-binaries/targets.json` is the one list of targets.**
   `scripts/pack-npm.mjs` builds each binary package from it, and an audit
   checks `optionalDependencies` against it. No per-target `package.json` is
   checked in.
4. **The Linux targets are musl**, so one binary runs on glibc and musl
   distributions.
5. **A new app depends on the runtime version its CLI came with.** The
   launcher passes its own package version to the binary; `create` writes it
   into the app's `package.json`.

## Evidence

- `apps/example` builds and runs every check on a Pixel 2 and on the iOS
  simulator with the runtimes taken from the `crosstive` package and no
  hand-written `Podfile` or `settings.gradle` entry.
- `bun install` at the repository root succeeds while the optional binary
  packages are unpublished.
- The launcher's tests cover the binary lookup, the missing-binary error in
  plain and `--json` form, and the exit code it passes through.
- See [Verification](#verification) for the tarball install.

## Verification

Run on 2026-12-08 with tarballs from `scripts/pack-npm.mjs` at version
`0.0.0`, on a macOS arm64 machine with no Rust toolchain on `PATH`:

1. `npx crosstive create` from the `crosstive` and
   `@crosstive/cli-darwin-arm64` tarballs created an app.
2. The app installed the `@crosstive/kv`, `@crosstive/crypto`, and
   `@crosstive/device` tarballs, and a thin module scaffolded outside this
   repository with `crosstive module new region --kind platform`.
3. `crosstive prebuild`, `crosstive prebuild --check`, and `crosstive doctor`
   passed. No `Podfile` or `settings.gradle` line was written by hand.
4. A Release build ran on an iOS 26.5 simulator and on a Pixel 2 (Android 11).
   Each printed a stored `kv` value, the SHA-256 of `abc`, random bytes, the
   device model and system version, the region module's language and time
   zone, and a listener with `remove`.

The other CLI targets, built on the same machine with
`scripts/pack-npm.mjs --target <name>`:

| Target        | Built with         | Run                                                                                                                                       |
| ------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `darwin-x64`  | `cargo build`      | Under Rosetta: `--version`, `schema --json`                                                                                               |
| `linux-x64`   | `cargo zigbuild`   | Installed with npm in Node 22 containers (Alpine for arm64, Debian for both): the launcher ran `--version`, `create`, and `doctor --json` |
| `linux-arm64` | `cargo zigbuild`   | Installed with npm in Node 22 containers (Alpine for arm64, Debian for both): the launcher ran `--version`, `create`, and `doctor --json` |
| `win32-x64`   | `cargo xwin build` | Not run (no Windows machine); the file is a PE32+ x86-64 console executable and packs like the others                                     |

Not verified: a run of the Windows binary (Hyo approved `cargo-xwin`, which
downloads the Microsoft CRT and SDK under Microsoft's license, on 2026-12-13),
an install from the registries (nothing is published), a physical iOS device,
and a thick module built outside this repository against crates.io (the
three runtime crates are unpublished, so that build used a path patch).

## Consequences

- One version, `runtime` in `crosstive-versions.json`, covers the JavaScript,
  C++, Swift, and Kotlin runtimes. They cannot drift apart.
- The `crosstive` package is published publicly, so its `package.json` is no
  longer `private`.
- A CLI release publishes six npm packages in order: the five binaries, then
  `crosstive`. The binary packages follow the `cli` version; `crosstive`
  follows `runtime` and pins the `cli` version it launches.
  [ADR 0016](0016-one-release-version.md) later merged `runtime`, `cli`, and
  every module into one version.
- An app that does not use React Native's autolinking must add the pod and
  the Gradle project itself.
- `bun` and `npm` skip an optional dependency that fails to install, so a
  machine with no matching binary gets a clear `BINARY_NOT_FOUND` from the
  launcher instead of an install error.

## Alternatives

- **Publish the Kotlin runtime to Maven Central and the Swift runtime as a
  Swift package.** Standard for native libraries, and it adds two registries,
  two credentials, and a version match that only a release check can enforce.
- **A download in `postinstall`.** One npm package, and it breaks offline
  installs, `--ignore-scripts`, and lockfile integrity.
- **A WebAssembly CLI.** No per-platform packages; `build-rust` and `generate`
  need to start `cargo`, which a sandboxed runtime does not make simpler.
- **glibc Linux binaries.** Smaller, and they fail on Alpine-based CI images.
