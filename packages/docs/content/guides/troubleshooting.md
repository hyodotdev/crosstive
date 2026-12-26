---
title: Fix common problems
description: What the usual build and launch failures of a Crosstive app mean and how to fix each.
---

Start with `doctor`. It names most setup problems with a fix:

```bash
npx crosstive doctor
```

Each finding has a stable ID, listed with what it prevents under
[finding IDs](/cli/doctor#finding-ids). The rest of this page covers what
`doctor` cannot see.

## The build stops before it compiles

| Message or code              | Cause                                                                                                                    | Fix                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `CONFIG_INVALID`             | A typo, an unknown key, a missing file, or an unset `${env.NAME}` in `crosstive.json`; or a file `native/` does not take | The message names the key or the file. `npx crosstive schema config` prints every key.                                 |
| `IOS_INFO_PLIST_KEY_MISSING` | A module needs a permission text you have not written                                                                    | Add the key it names under `ios.infoPlist`.                                                                            |
| `ANDROID_VALUE_MISSING`      | A module needs a value you have not set, such as an SDK's app key                                                        | Add the name it gives under `android.values`.                                                                          |
| `NATIVE_DIR_NOT_MANAGED`     | `ios/` or `android/` exists and Crosstive did not create it                                                              | Keep maintaining it by hand, or [hand it over](/getting-started/existing-app#let-crosstive-write-the-native-projects). |
| `DEPENDENCIES_NOT_INSTALLED` | `package.json` names a package that is not in `node_modules`                                                             | Run `npm install` first.                                                                                               |

`npm run ios`, `npm run android`, and `npm run web` stop with these codes
before any file is written. `COMMAND_FAILED` from them means a build tool
they started failed; that tool's output, above the error, says why.

Every code is under [error codes](/cli#error-codes).

## Xcode or Android Studio says the project is out of date

`crosstive.json`, `native/`, or the installed modules changed after the
native project was written. Run the command the message names, such as
`npx crosstive build ios --no-compile`, and build again.
`npm run ios` and `npm run android` never stop on this, because they write
the project first.

## An edit to `ios/` or `android/` disappeared

A build owns the files it wrote and replaces them. Set the value in
`crosstive.json`, or put the code or manifest entry in
[`native/`](/getting-started/native-code).

## A module is `undefined` or throws at its first call

The installed app does not contain the module's native code.

- Rebuild after adding a module: `npm run ios` or `npm run android`. A reload
  is not enough.
- A build started in Xcode or Android Studio does not add the module to the
  project; it stops and
  [says the project is out of date](#xcode-or-android-studio-says-the-project-is-out-of-date).
- A value that is always `null`, an event that never fires, or a Promise that
  rejects with `unavailable` is different: the member does not exist on this
  platform. The module's page says where each member works.

## The iOS build fails

- **React Native's SwiftPM setup stops and names a library:** that library
  ships no `Package.swift`. Generate one, or build the app with CocoaPods; see
  [A library without `Package.swift`](/guides/libraries#a-library-without-package-swift).
- **`CONFIG_INVALID` names `ios.useFrameworks`, `ios.staticPods`, or
  `ios.podfileVariables`:** these are `Podfile` settings and the app builds
  with SwiftPM. Remove the key, or set `ios.packageManager` to `cocoapods`.
- **Signing fails on a device:** set `ios.teamId` and run the app again.

In an app that [builds with CocoaPods](/cli/build#swiftpm-or-cocoapods):

- **After adding a module or library, in a build started from Xcode:**
  `pod install` was not run. `npm run ios` runs it when it is needed.
- **`pod install` fails on a version:** `doctor` reports an Xcode or CocoaPods
  version React Native does not accept.
- **The link step fails with `Undefined symbols` that start with
  `facebook::react::`:** `Pods/` holds React Native's Release framework in a
  Debug build, or the reverse. Delete `ios/Pods` or `tvos/Pods` and build
  again.
- **The link step fails with `ios.useFrameworks` and a module that brings an
  SDK, such as FirebaseAnalytics, or the app stops at start with
  `Library not loaded`:** `crosstive` 0.1.0 does not support those SDKs with
  frameworks. Update `crosstive` and build again.
- **A pod does not build with frameworks:** a library that needs
  `ios.useFrameworks` may break another pod's C++ headers. Name that pod in
  `ios.staticPods`; see the
  [Firebase recipe](/getting-started/native-code#recipes).

## The Android build fails

- **A JDK or NDK version error:** `doctor` reports both.
- **The package name changed and old classes are still found:** run
  `npm run android` again; the build clears React Native's autolinking cache
  when `android/` changes.
- **A release build crashes and a debug build does not:** with
  `android.minify`, R8 removed a class a library reaches by name. Add the
  library's keep rules to `native/android/proguard-rules.pro`.
- **Google Play refuses the bundle as debug-signed:** the variable named by
  `android.signing.storeFile` was not set when Gradle ran.

## The app closes at launch

Read the native log: Xcode's console, or `adb logcat`.

- **Right after the launch screen on iOS, when using a feature:** a missing
  `Info.plist` permission text. `doctor` reports it as
  `modules/ios-info-plist-key-missing` for Crosstive modules; for another
  library, add the key its instructions name.
- **On Apple TV or after adding react-native-tvos:** two copies of React
  Native. Keep the `overrides` entry described under
  [Apple TV](/cli/build#apple-tv).
- **A library reports the bridge is missing:** it supports only the old
  architecture, which Crosstive does not run.

## Metro cannot find a module

Stop Metro and start it with an empty cache:

```bash
npm start -- --reset-cache
```

## The `crosstive` command does not start

`BINARY_NOT_FOUND` means the package manager skipped the optional package
that holds the command for your system. Install again with
optional dependencies turned on. The
[supported systems](/concepts/prebuilt-binaries) are listed with the binaries.

## Still stuck

Open an [issue](https://github.com/hyodotdev/crosstive/issues) with the output
of `npx crosstive doctor --json` and the first error of the failing build.
