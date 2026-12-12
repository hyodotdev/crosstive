# 0021: Building is one step; there is no `prebuild`

## Status

Accepted on 2026-12-19. Hyo asked to remove the prebuild concept, a change to
a native asset or an installed module needs a build and nothing else, and
approved the design the same day. It removes a command and adds one, renames
a generated file and two finding IDs, and changes what a new app's scripts
run. It replaces decision 5 of
[ADR 0019](0019-swiftpm-and-one-run-command.md) and the command name in
[ADR 0012](0012-prebuild-owns-native-directories.md); what a build owns and
how it knows its files are unchanged.

## Context

Expo named the step that writes `ios/` and `android/` because it is optional
there: an app in Expo Go has no native project, and a developer decides when
to leave that mode. A Crosstive app has no such mode. It always has a native
project, so writing it is the first thing every build does.

[ADR 0019](0019-swiftpm-and-one-run-command.md) put that step inside
`crosstive run` and kept `prebuild` as a command for the cases `run` did not
cover: a build in Xcode or Android Studio, a store build, the web, tvOS, and
a check in automation. A developer still had to know the word, and when to
type it. Most guides named it, and forgetting it built the old settings
without an error.

## Decision

1. **There is no `prebuild` command and no step before a build.** The native
   project is written by the two commands that build: `crosstive build` and
   `crosstive run`. Docs and messages say "build the app again" for a change
   to `crosstive.json`, an asset it names, `native/`, or the installed
   modules.
2. **`crosstive build <platform>`** builds the app for `android`, `ios`,
   `tvos`, or `web` in three steps: it writes the native project, resolves
   the native libraries (React Native's SwiftPM setup, or `pod install` when
   the Podfile or a dependency changed), and compiles with the platform's
   tool. That tool is React Native's `build-android`, `build-ios`, or
   `bundle` for the web, and `xcodebuild` on the workspace in `tvos/`. An
   argument or flag `build` does not have goes to the tool.
3. **Three flags cover what `prebuild` was typed for.** `--no-compile` stops
   after the libraries are resolved, for a build in Xcode or Android Studio.
   `--check` writes and starts nothing and exits `1` when the native project
   would change. `--clean` deletes the native directory first and needs
   `--yes`. A platform is always named; no flag acts on every platform.
4. **`crosstive run <platform>`** is the first two steps of `build`, then
   React Native's `run-ios` or `run-android`.
5. **A new app's scripts are these commands:** `ios` and `android` are
   `crosstive run`, and `web` is `crosstive build web`. It has no `prebuild`
   script.
6. **Names that held the word change.** The record in each native directory
   is `.crosstive-native.json`. The `doctor` findings are
   `native/config-drift` and `native/directory-unmanaged`. `crosstive add`
   lists `crosstive run` as the next step.

## Evidence

- An app created from packed tarballs built for the web with `npm run web`
  alone. After `displayName` changed, `build web --check` exited `1` naming
  `web/index.html`, the next `npm run web` rewrote the title, and the check
  exited `0`.
- In the same app, `crosstive build android --mode release` wrote
  `android/app/build/outputs/bundle/release/app-release.aab` with no command
  before it.
- `crosstive build ios --no-compile` ran React Native's SwiftPM setup and
  stopped, and `build ios --check` then reported no change. Without the
  flag, the same command compiled `Starter.app` for the simulator.
- `crosstive build tvos -- -configuration Release -sdk appletvsimulator` on
  `apps/example` ran `pod install`, then `xcodebuild`, and built
  `CrosstiveExample.app`; a second run skipped `pod install`.
- The same build in the Debug configuration, which is what `build tvos`
  with no argument runs, built the app too. Its first run failed at the link
  step because `tvos/Pods` held React Native's Release framework from an
  earlier build while React Native's own marker said Debug; putting that
  state back failed the same way, and deleting `tvos/Pods` and building again
  fixed it.
- An integration test runs `build` and `run` against stand-ins for Node.js,
  CocoaPods, and Xcode and compares the tools started, in order, for each
  platform and flag.
- Not run: a store upload of the Android bundle, an iOS archive signed for
  the App Store, and the Apple TV build on a device.

## Consequences

- A guide names two commands, and neither has to come before the other.
- A developer who builds in Xcode or Android Studio after changing
  `crosstive.json` still has to run `build --no-compile` first. Nothing in
  the generated project detects a stale one yet; a build phase that does is
  a later change.
- `build ios --no-compile` needs the network the first time, for React
  Native's frameworks, where `prebuild` needed none. `--check` still needs
  none.
- Checking every platform in automation is one command per platform.
- An app built with an earlier, unpublished version renames
  `.crosstive-prebuild.json` to `.crosstive-native.json` in each native
  directory, or its next build stops with `NATIVE_DIR_NOT_MANAGED`.
- The docs audit cannot check a flag typed after `crosstive build` or
  `crosstive run`, because either may belong to the tool.

## Alternatives

- **Rename `prebuild` to `sync`.** One command writes the project, as
  before, under a name that does not suggest Expo. A developer still has a
  step to remember, which is what the request removes.
- **Keep `prebuild` and hide it from the guides.** No contract changes, and
  the first error message or `--help` shows the word again.
- **`--no-compile` writes the project and stops, without the libraries.**
  It needs no tool and no network. Xcode then fails on React Native's
  missing frameworks, and the fix is the step this decision removes.
- **`build` with no platform builds every platform.** One command in
  automation, and a release build of three platforms when someone forgets
  the argument.
