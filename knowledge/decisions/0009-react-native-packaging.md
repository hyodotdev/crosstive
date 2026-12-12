# 0009: A module is a React Native library that autolinking installs

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

The brief requires each module package to be a valid React Native library on
its own, so that `npm install` and a rebuild are enough.
[0002](0002-thin-module-call-path.md) left one question open: the spike
registered its C++ TurboModule by editing the app's `OnLoad.cpp`, and
registration from a library was unverified.

## Decision

The generator writes every build file a module needs. A module author writes
`package.json` and the implementation, nothing else.

| File                                        | Kind | What it does                                                                  |
| ------------------------------------------- | ---- | ----------------------------------------------------------------------------- |
| `react-native.config.js`                    | both | Tells autolinking where the Android code is and which C++ class to create     |
| `Crosstive<Name>.podspec`                   | both | iOS: C++ glue, the Swift bridge and implementation, or the Rust XCFramework   |
| `generated/ios/Crosstive<Name>Provider.mm`  | both | iOS: hands the C++ module to React Native                                     |
| `generated/android/CMakeLists.txt`          | both | Android: static library of the C++ glue, linked into the app's native library |
| `generated/build.gradle`                    | thin | Android: library of the Kotlin implementation and the generated bridge        |
| `generated/android/kotlin/<Name>Package.kt` | thin | Android: the package class autolinking looks for                              |

How each piece is found:

- **Android, C++.** React Native's autolinking treats a dependency as a C++
  module when `react-native.config.js` sets `cxxModuleCMakeListsPath`,
  `cxxModuleCMakeListsModuleName`, and `cxxModuleHeaderName`. It adds the CMake
  directory to the app build and creates the class when JavaScript asks for
  the module by name.
- **Android, Kotlin.** A thin module is also an Android library, which
  autolinking adds as a Gradle project. The Gradle project is `generated/`, not
  the module root, because React Native reads the `package.json` one directory
  above it.
- **iOS.** `codegenConfig.ios.modulesProvider` in `package.json` maps the
  module name to the generated provider class.
- **No React Native Codegen spec.** `codegenConfig` names a library with no
  spec files. React Native's codegen then emits an empty library, which
  autolinking requires before it will register a C++ module.

`package.json` is hand-written because it also holds the version, which only
the release workflow changes. It must carry this block, with the names the
generator uses:

```json
"codegenConfig": {
  "name": "Crosstive<Name>Spec",
  "type": "modules",
  "jsSrcsDir": "src",
  "ios": { "modulesProvider": { "Crosstive<Name>": "Crosstive<Name>Provider" } }
}
```

A thin module adds what its implementation needs in two optional files that
the generated Gradle build picks up: `android/AndroidManifest.xml` and
`android/dependencies.gradle`.

**Prebuilt Rust.** `crosstive build-rust` compiles a thick module for every
target and writes `rust/dist/`: an XCFramework (device, and a simulator slice
for arm64 and x86_64) and one static library per Android ABI. The podspec and
the CMake file link from there. `rust/dist/` is build output and ignored by
git. The release workflow builds it and `scripts/pack-npm.mjs` includes it in
the npm package.

## Evidence

- `apps/example` depends on the two fixtures and the three modules through
  `package.json` only. No source file under its `ios/` or `android/` names a
  module. It built in release mode and passed every check on the iOS
  simulator, an Android emulator, and a Pixel 2 on 2026-12-07.
- The behavior of autolinking described above was read from the sources of
  React Native 0.88.1 and `@react-native-community/cli` 20.2.0.

### Limits of this evidence

- The example was rebuilt for both platforms with the Rust toolchain taken
  off `PATH`, after `rust/dist/` had changed, and passed every check. A
  machine that never had Rust installed was not used.
- The modules were linked from the repository with `link:` dependencies. An
  install from a packed npm tarball was not run.
- `rust/dist/` must be a real directory. CocoaPods does not follow a symlinked
  directory when it resolves `vendored_frameworks`.

## Consequences

- The Kotlin and Swift runtimes that thin modules import ship inside the
  `crosstive` npm package, which autolinking installs like any other library
  ([0011](0011-runtime-and-cli-distribution.md)).
- `audit:parity` checks each module's `codegenConfig` against the names the
  generator uses, since a typo there fails at app start, not at build.
- A module that targets one platform gets `null` for the other in
  `react-native.config.js`, so autolinking skips it there.

## Alternatives

- **Crosstive's own Gradle and CocoaPods plugins.** More control, and an extra
  install step that React Native does not need.
- **A React Native Codegen spec per module.** Would make TypeScript a second
  contract source, which [0001](0001-spec-source-is-rust.md) rules out.
- **Generate `package.json`.** Removes the `codegenConfig` typo risk and puts
  a version field under the generator.
