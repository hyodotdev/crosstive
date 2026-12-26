---
title: Add Crosstive to an app
description: Install Crosstive modules in a React Native app you already have and keep its native projects by hand.
---

A Crosstive module is an ordinary React Native library. React Native
autolinking installs it, so an existing app needs no `crosstive.json` and
keeps building with React Native's own commands. For an app made with Expo, see
[Move an Expo app to Crosstive](/getting-started/from-expo).

## Requirements

- The React Native New Architecture. Crosstive modules are C++ TurboModules
  and do not load on the old bridge.
- A React Native version the `crosstive` package accepts as a peer. Your
  package manager warns when the installed version is outside the range.

## Install

```bash
npx crosstive add kv
npm install
pod install --project-directory=ios
```

`add` writes `crosstive` and `@crosstive/kv` into `package.json` at one
version: `crosstive` carries the runtime every module shares and the
`crosstive` command, and every module is released at its version. Rebuild
the iOS and Android apps.

## Add what the modules require

Your native projects are yours, so nothing edits them. Ask what is missing:

```bash
npx crosstive doctor
```

`doctor` reports each `Info.plist` key and Android permission a module needs
and your project lacks, with the file to change. It also names a font that a
package brings, such as the icons of [Crosstive UI](/ui), and where to copy it.
Add them by hand. See the
[finding IDs](/cli/doctor#finding-ids) for the full list of checks.

Some modules start with the app or hear of its events: those for push, links, calls,
Firebase, updates, and work in the background. Your app has to do what Crosstive's
`AppDelegate.swift`, `SceneDelegate.swift`, `MainApplication.kt`, and `MainActivity.kt` do
for them. [Create an app](/getting-started) beside yours, build it once, and copy
these lines from its `ios/` and `android/`.

## Let Crosstive write the native projects

`crosstive build` and `crosstive run` refuse a native directory they did not
create. To hand a platform over, add a `crosstive.json`, move your native
settings into it and your native code into
[`native/`](/getting-started/native-code), and replace the directory:

```bash
npx crosstive build ios --no-compile --clean --yes
```

This deletes `ios/`, and with it anything you did not move. The new `ios/`
builds with SwiftPM unless `crosstive.json` sets
[`ios.packageManager`](/cli/build#swiftpm-or-cocoapods) to `cocoapods`. Read
[what a build owns](/getting-started/build#what-it-owns) first, and compare the new
directory with the old one in Git.
