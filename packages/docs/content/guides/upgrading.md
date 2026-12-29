---
title: Upgrade an app
description: Move an app to a new Crosstive version or a new React Native version, and check that the native projects followed.
---

Every module is built for one version of `crosstive`, so an upgrade changes them
together. The next build rewrites the native projects for the new version.

## Upgrade Crosstive

```bash
npm install --save-exact crosstive@latest
npx crosstive add router
npm install
npm run ios
npm run android
```

1. Install the new `crosstive`. Before 1.0, install it at an exact version
   and read its card on [Updates](/updates) first: a release may change an
   API.
2. Run `add` with one Crosstive package of the app, such as `router`. It moves
   all the others too, to the versions for the new `crosstive`.
3. Build the app with `npm run ios` and `npm run android`. The templates of
   `ios/`, `android/`, and `web/` ship inside the command, so the first build
   on a new version may rewrite files there. Your `crosstive.json` and
   `native/` are not changed.

`npx crosstive doctor` reports a package left behind as
`modules/runtime-version-mismatch`.

From 0.2 or older, [Upgrade to 0.3](/guides/upgrading-0-3) lists every name that changed.

## Take a fix to one module

A module or a library can be released alone, for the `crosstive` that is out. Its card
on [Updates](/updates) does not list `crosstive`, and you change nothing else:

```bash
npx crosstive add audio
npm install
npm run ios
npm run android
```

`add` also brings the fixes there are for the app's other Crosstive packages.

## An app created before SwiftPM

A build writes an iOS project that builds with
[SwiftPM](/cli/build#swiftpm-or-cocoapods). An app whose `ios/` was
written for CocoaPods chooses one of the two before its next build:

- **Stay on CocoaPods:** set `ios.packageManager` to `cocoapods` in
  `crosstive.json`. Nothing else changes.
- **Move to SwiftPM:** remove `ios.useFrameworks`, `ios.staticPods`, and
  `ios.podfileVariables`, which fail with `CONFIG_INVALID` under SwiftPM, and
  write `ios/` again. This deletes `ios/` and rewrites it:

  ```bash
  npx crosstive build ios --no-compile --clean --yes
  ```

An app on react-native-tvos stays on CocoaPods without the key.

Such an app's `ios` and `android` scripts also start React Native directly.
Set them to `crosstive run ios` and `crosstive run android` in `package.json`,
as a new app has them, and its `web` script to `crosstive build web`; see
[`crosstive run`](/cli/run).

## Upgrade React Native

Each Crosstive version writes native projects for one React Native version,
the one `npx crosstive create` puts in a new app's `package.json`. Upgrade
React Native by upgrading Crosstive to a version built for it:

1. Upgrade Crosstive as above.
2. Set `react`, `react-native`, and the `@react-native/*` and
   `@react-native-community/cli*` packages in `package.json` to the versions a
   new app gets. `npx crosstive create` into an empty directory shows them.
3. Run `npm install`, and build the app again.

You do not use React Native's Upgrade Helper: it describes edits to `ios/`
and `android/`, which a build writes for you.

`doctor` reads the Node.js, Xcode, and JDK versions the new React Native
needs and reports a tool that is too old.

## When an upgrade breaks the build

- Delete the build output: `rm -rf ios/build android/app/build android/.gradle`,
  and run the app again.
- Write a native project from nothing with
  `npx crosstive build ios --no-compile --clean --yes`, and the same for
  `android`. That deletes the directory, so nothing kept only there survives;
  what you own is in `crosstive.json` and `native/`.
- Upgrade the other native libraries too. A library built for an older React
  Native is the usual cause of a compile error after an upgrade.
