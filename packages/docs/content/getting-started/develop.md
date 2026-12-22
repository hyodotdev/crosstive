---
title: Run and debug
description: Run a Crosstive app on a simulator or a phone, see changes as you save, and know when a rebuild is needed.
---

A Crosstive app is a React Native app, so React Native's own tools build and
debug it. `npm run ios` and `npm run android` bring the native project up to
date first, so a native change needs nothing but running them again.

## Run on a simulator or emulator

```bash
npm run ios
npm run android
```

Each script is [`crosstive run`](/cli/run). It makes `ios/` or `android/`
match `crosstive.json`, `native/`, and the installed modules, then builds the
app, installs it, and starts Metro, the server that sends your JavaScript to
the app. `npm start` starts Metro alone when the app is already installed.

A flag for React Native goes after `--`, which tells npm to hand it on;
`crosstive run` passes a flag it does not know to React Native.

## Run on a phone

- **iPhone:** set `ios.teamId` in `crosstive.json` to your Apple team, then
  run `npm run ios -- --device "Name of iPhone"`.
- **Android:** turn on USB debugging, connect the phone, and run
  `npm run android`. With several devices attached, add
  `-- --device <serial>`; `adb devices` lists the serials.

A release build shows what users get, without Metro:

```bash
npm run ios -- --mode Release
npm run android -- --mode release
```

## What a change needs

| You changed                                  | Do this                                       |
| -------------------------------------------- | --------------------------------------------- |
| TypeScript, JavaScript, or an imported image | Save. Fast Refresh updates the running app.   |
| `crosstive.json` or a file in `native/`      | Run `npm run ios` or `npm run android` again. |
| Added or removed a module or native library  | The same, after `npm install`.                |

Reloading JavaScript cannot add native code to an installed app, so a module
added without a new build fails at its first call.

A build in Xcode or Android Studio stops after such a change and names the
command to run: `npx crosstive build ios --no-compile` or
`npx crosstive build android --no-compile`. It writes the native project and
resolves its libraries, and leaves the compiling to the IDE.

## Debug

In the terminal where Metro runs:

| Key | Does                                                             |
| --- | ---------------------------------------------------------------- |
| `r` | Reloads the app                                                  |
| `d` | Opens the developer menu on the device                           |
| `j` | Opens React Native DevTools: console, sources, network, profiler |

Native logs are in Xcode's console for iOS and in `adb logcat` for Android.
Look there when the app closes before JavaScript starts.

A module call that fails throws the module's error class. Its `code` is one
of the codes on the module's page, so handle it by code, not by message:

```ts
import { SecureStore, SecureStoreError } from "@crosstive/secure-store";

try {
  await SecureStore.set("session", "a secret");
} catch (error) {
  if (error instanceof SecureStoreError && error.code === "locked") {
    // The device is locked; try again when the app is in front.
  } else {
    throw error;
  }
}
```

## Check the project

```bash
npx crosstive doctor
npm run typecheck
```

[`doctor`](/cli/doctor) checks the tool versions, `crosstive.json`, the native
projects, and what each installed module requires. Run it first when a build
fails; [Fix common problems](/guides/troubleshooting) lists what the usual
errors mean.

## The web

```bash
npm run web
npx serve --single web/dist
```

`npm run web` bundles the app into `web/dist/`, and any static web server shows it.
[Run on the web](/guides/web) covers what differs in a browser.
