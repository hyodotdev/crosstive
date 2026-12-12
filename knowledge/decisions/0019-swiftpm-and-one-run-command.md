# 0019: iOS builds with SwiftPM, and one command runs the app

## Status

Accepted on 2026-12-18. Hyo asked for both outcomes, no CocoaPods for the
developer and no decision about when to run `prebuild`, and approved the
design the same day. It adds public contracts: a generated file in every
module, a `crosstive.json` key, a CLI command, and what a new app's scripts
run. [ADR 0021](0021-build-is-one-step.md) replaces decision 5: `prebuild`
is no longer a command, and `crosstive build` covers what it was kept for.

## Context

A new app needed four commands before it ran on iOS: `npm install`,
`crosstive prebuild`, `pod install`, `npm run ios`. Leaving out `pod install`
fails the build on a missing file list, and leaving out `prebuild` after a
change to `crosstive.json` builds the old settings without an error. Both
steps are ones a tool can decide.

React Native 0.88 builds an iOS app with SwiftPM: `react-native spm`
downloads React Native as prebuilt frameworks and links each installed
library through its `Package.swift`. A library without one stops the setup.
Crosstive modules had none, and a thin module mixes Swift with C++ in one
directory, which SwiftPM does not compile as one target.

react-native-tvos 0.88.1-0 carries the same scripts, but they ask for
frameworks it does not publish.

## Decision

1. **Every module ships a generated `Package.swift`**, beside its podspec.
   The C++ glue and the provider class are one target; a thin module's Swift
   is a second one that the first depends on, and a thick module's Rust
   library is a binary target. Swift and C++ already meet only at the C ABI,
   so no source file changes. `packages/core` ships one for the Swift runtime
   and the C++ headers.
2. **An iOS app builds with SwiftPM.** `prebuild` writes the project already
   linked to React Native's packages, the files `react-native spm` would
   write, so that command changes none of them and `prebuild --check` stays
   exact. `ios/Podfile` stays as two comment lines because React Native's CLI
   finds the iOS project by it.
3. **`ios.packageManager` in `crosstive.json`** chooses `swiftpm` or
   `cocoapods`. Unset, it is `swiftpm`, and `cocoapods` for an app on
   react-native-tvos. `ios.useFrameworks`, `ios.staticPods`, and
   `ios.podfileVariables` need `cocoapods` and are an error without it.
4. **`crosstive run ios` and `crosstive run android`** bring the native
   project up to date, resolve the native libraries (React Native's SwiftPM
   setup, or `pod install` when the Podfile or a dependency changed), and
   start React Native's `run-ios` or `run-android`. A flag `run` does not have goes to
   that command. A new app's `ios` and `android` scripts run it, and its
   `web` script runs `prebuild --platform web` before it bundles.
5. **`prebuild` stays a command.** A build in Xcode or Android Studio, a
   store build, `--check` in automation, the web, and tvOS use it directly.

## Evidence

- An app created from packed tarballs, with all 16 modules, built and
  started on an iPhone simulator with `npm install` and `npm run ios` alone.
  Two Rust modules and three Swift modules returned values on screen. The
  Release configuration built.
- After that run, `react-native spm` changed no file `prebuild` wrote, and
  `prebuild --check` reported none.
- `https://repo1.maven.org/maven2/com/facebook/react/react-native-artifacts/0.88.1-0/`
  answers 404, and react-native-tvos's CocoaPods script reads the same
  artifacts from `io/github/react-native-tvos`, which the SwiftPM script does
  not.
- Not run: an archive signed for the App Store, a device build, and an app
  with a third-party library that has no `Package.swift`.

## Consequences

- A developer installs Xcode, not CocoaPods, and runs two commands.
- The first `run ios` downloads React Native's frameworks, about 2 GB under
  `~/Library/Caches/ReactNative`, and needs the network.
- The SwiftPM project files in the template are React Native 0.88.1's
  output. A React Native upgrade regenerates them
  (`packages/template/README.md`).
- A third-party library without a `Package.swift` stops the SwiftPM setup
  with an error that names it. The app sets `ios.packageManager` to
  `cocoapods`, or generates one with `react-native spm scaffold`.
- `apps/example` is on react-native-tvos, so the checks in this repository
  still build with CocoaPods. The SwiftPM path is checked with an app created
  from tarballs.
- Two ways to build iOS stay in the template until react-native-tvos
  publishes SwiftPM frameworks.

## Alternatives

- **A flag on `prebuild` that runs the tools.** Rejected: `prebuild` runs no
  code and uses no network, which is what makes `--check` safe anywhere.
- **Run `react-native spm` from `prebuild` and compare nothing after it.**
  Rejected: the project file would differ from the template after every
  build, and `--check` could not tell an edit from the tool's output.
- **Remove the podspecs.** Rejected while tvOS and third-party libraries
  need CocoaPods.
- **No key; choose by what is installed.** Rejected: an app whose library has
  no `Package.swift` needs a way to say so, and a setting that changes the
  project belongs in `crosstive.json`.
