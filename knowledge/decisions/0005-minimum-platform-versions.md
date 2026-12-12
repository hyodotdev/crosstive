# 0005: Minimum platform versions follow React Native 0.88

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

crosstive sits on React Native and supports the New Architecture only, so it
cannot support a platform version React Native does not. The values below were
read from `react-native@0.88.1` on 2026-12-07, the current stable release, and
are the ones the Stage 0 spike built with.

| Setting               | React Native 0.88.1 | Source in the package                 |
| --------------------- | ------------------- | ------------------------------------- |
| iOS deployment target | 15.1                | `scripts/cocoapods/helpers.rb`        |
| Minimum Xcode         | 16.1                | `scripts/cocoapods/helpers.rb`        |
| Android `minSdk`      | 24                  | `gradle/libs.versions.toml`           |
| Android `compileSdk`  | 37                  | `gradle/libs.versions.toml`           |
| Android `targetSdk`   | 36                  | `gradle/libs.versions.toml`           |
| Android NDK           | 27.1.12297006       | `gradle/libs.versions.toml`           |
| Kotlin                | 2.2.0               | `gradle/libs.versions.toml`           |
| Android Gradle Plugin | 9.2.1               | `gradle/libs.versions.toml`           |
| Node.js               | 22.11 or newer      | app template `package.json` `engines` |

## Decision

- crosstive's minimums equal React Native's for the React Native version it is
  built against: iOS 15.1 and Android API 24 today. crosstive adds no stricter
  floor of its own.
- A module may declare a higher minimum for a member; the mechanism is a
  Stage 1 spec decision.
- The first release supports one React Native minor (0.88). Supporting a range
  is decided when 0.89 ships, with the conformance suite as the test.
- Rust targets: `aarch64-apple-ios`, `aarch64-apple-ios-sim`,
  `x86_64-apple-ios`, `aarch64-linux-android`, `armv7-linux-androideabi`,
  `x86_64-linux-android`, `i686-linux-android`. These match the architectures
  the React Native template builds.

## Evidence

The spike built and ran in release configuration against these values on an
iOS 26.5 simulator (Xcode 27.1). It built only `arm64` slices; the other Rust
targets in the list are unverified.

## Consequences

- Prebuilt xcframeworks need an `x86_64` simulator slice. A release build for
  the simulator links every architecture, and the spike's link failed until it
  was limited to the active one.
- Raising React Native's version can raise crosstive's minimums. That is a
  breaking change for apps and is called out in the release card.

## Alternatives

- **A higher floor than React Native** (for example iOS 16 for newer Swift
  concurrency APIs): excludes apps React Native still supports, with no
  feature in the first three modules that needs it.
