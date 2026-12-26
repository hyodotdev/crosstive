---
title: Create an app
description: Create a React Native app with Crosstive, add a module, and run it.
---

## Before you start

You need what React Native needs: Node.js, and Xcode 26.4 or newer for iOS or the
Android SDK with a JDK for Android. The web needs only a browser. You do not need Rust
or, unless the app [builds with CocoaPods](/cli/build#swiftpm-or-cocoapods),
CocoaPods.
[`crosstive doctor`](/cli/doctor) checks the versions against the React Native
your app installs.

## Create the app

```bash
npx crosstive create my-app
cd my-app
npm install
```

`create` writes a React Native app on the New Architecture: `App.tsx`, the
first screen in `app/index.tsx`, `crosstive.json`, and the `ios/`, `android/`,
and `web/` projects. It installs nothing
and uses no network, so `npm install` is the next step. Pass
`--package-manager` to see the next steps for yarn, pnpm, or bun. A
[monorepo](/cli/create#in-a-monorepo) needs no other setup.

## Run it

```bash
npm run ios
npm run android
```

Each script is [`crosstive run`](/cli/run): it brings the native project up to
date, then builds and starts the app with React Native. The first iOS run
downloads React Native's prebuilt frameworks, which takes a few minutes.

On the web, `npm run web` bundles the app into `web/dist/`. Serve that directory
with any static web server and open it in a browser. There is no web dev
server or Fast Refresh yet, so run `npm run web` again after each change.

## Add a module

Add it with `crosstive add`, install, and run the app again:

```bash
npx crosstive add kv
npm install
npm run ios
```

`add` pins the module to the version of your `crosstive`. The runtime, the
CLI, and every module are released together at one version, so there is no
compatibility table to check.

Call it from any component:

```ts
import { Kv } from "@crosstive/kv";

Kv.set("theme", "dark");
Kv.get("theme"); // "dark"
```

Most members of the other modules return a promise. Call those with `await`
inside an `async` function, such as an event handler.

A module is native code, so reloading JavaScript is not enough: run the app
again. `npm run ios`, `npm run android`, and `npm run web` first apply what
the module declares to the project they build.

## When a module needs a permission

Some members need something from the app. `Device.authenticate` shows the
Face ID prompt, and iOS requires the app to say why. `npm run ios` stops
before it builds and names the key:

```text
Set these keys under `ios.infoPlist` in crosstive.json, with the text iOS shows the user: `NSFaceIDUsageDescription` (needed by @crosstive/device).
```

Add the text and run `npm run ios` again. The text is yours to write: iOS
shows it to the user, and App Review reads it.

```json
{
  "name": "MyApp",
  "ios": {
    "infoPlist": {
      "NSFaceIDUsageDescription": "Confirms it is you before showing your notes."
    }
  }
}
```

Android permissions need no text, so they are added without a setting.
`npx crosstive modules list` shows what each installed module requires.

## Next

- [Run and debug](/getting-started/develop) the app on a simulator or a phone.
- [What a build does](/getting-started/build) and what it owns.
- [Add screens and navigation](/guides/navigation): each file under `app/` is
  a screen.
- The [modules](/modules) you can install today.
- [Build for the stores](/getting-started/release) when the app is ready.
