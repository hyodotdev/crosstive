# crosstive

Build React Native apps for iOS, Android, Apple TV, and the web. One config
file writes the native projects, one command builds and runs the app, and each
native module has the same typed API on every platform it supports. You never
install Rust.

```bash
npx crosstive create my-app   # a new React Native app
npx crosstive add kv          # or a module in the app you have
```

```ts
import { Kv } from "@crosstive/kv";

Kv.set("theme", "dark");
Kv.get("theme"); // "dark"
```

Start with [Create an app](https://crosstive.hyo.dev/getting-started) or
[Add Crosstive to an app](https://crosstive.hyo.dev/getting-started/existing-app), then
pick from the [modules](https://crosstive.hyo.dev/modules). Crosstive needs the React
Native New Architecture.

## What the package holds

| Path                             | Holds                                                                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                   | JavaScript runtime that generated facades import: `CrosstiveError`, `Subscription`, the lookup of a module's native object              |
| `src/index.web.ts`, `src/web/`   | The same entry on the web, and the web runtime: the WASI shim and IndexedDB files, the wire codec, the WebAssembly module host, `start` |
| `cpp/crosstive/`                 | Header-only C++ runtime that generated JSI glue includes: value conversion, wire reader and writer, promises, events, host adapters     |
| `ios/Sources`                    | Swift runtime of modules implemented in Swift; the pod `CrosstiveRuntime` (`CrosstiveRuntime.podspec`)                                  |
| `Package.swift`                  | The same runtimes for an app that builds with SwiftPM: the Swift package products `CrosstiveRuntime` and `CrosstiveCxx`                 |
| `cpp/CrosstiveCxx.cpp`           | An empty source file: SwiftPM builds no target without one, and the C++ runtime is headers only                                         |
| `android/`                       | Kotlin runtime of modules implemented in Kotlin; the Gradle library `:crosstive`                                                        |
| `bin/crosstive.js`               | Launcher that runs the prebuilt CLI binary for this machine from `@crosstive/cli-<os>-<arch>`                                           |
| `ios/Tests`, `ios/Package.swift` | Swift tests of the wire format (`bun run test:ios`); not published                                                                      |
| `android/src/test`               | Kotlin tests of the wire format (`bun run test:android`); not published                                                                 |

React Native autolinking installs the Swift package or the pod, and the Gradle
library, because the package is an app dependency; an app adds no line for them
([ADR 0011](https://github.com/hyodotdev/crosstive/blob/main/knowledge/decisions/0011-runtime-and-cli-distribution.md)).
Apps do not import from `cpp/`, `ios/`, or `android/`; generated module build
files find them through the installed package.

## The launcher

`bin/crosstive.js` resolves `@crosstive/cli-<process.platform>-<process.arch>`
and runs its binary with the same arguments, stdin, stdout, and exit code. It
sets `CROSSTIVE_PACKAGE_VERSION` so `crosstive create` writes the runtime
version the CLI came with.

- `CROSSTIVE_BINARY=<path>` runs another binary, for example one built with
  `cargo build -p crosstive-cli`.
- With no matching package it exits `1` with the code `BINARY_NOT_FOUND`, as
  JSON when `--json` was passed.

`optionalDependencies` must list every target in
[`packages/cli-binaries/targets.json`](https://github.com/hyodotdev/crosstive/blob/main/packages/cli-binaries/targets.json) at the
`crosstive` version; `scripts/pack-npm.mjs` fails when it does not.

```bash
node --test packages/core/bin/crosstive.test.mjs
```
