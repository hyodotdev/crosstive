---
title: crosstive run
description: Build the app and start it on a simulator, emulator, or device.
generated: flags run
---

```bash
npx crosstive run ios
npx crosstive run android
```

Builds the app and starts it. Nothing has to be run before it, `pod install`
included. In a new app, `npm run ios` and `npm run android` are these two
commands.

## What it does

1. Writes the native project and resolves its native libraries: steps 1 and
   2 of [`build`](/cli/build#what-it-does).
2. Starts React Native's `run-ios` or `run-android`, which compiles the app,
   installs it, and starts Metro.

## Pass arguments to React Native

A flag `run` does not have goes to `run-ios` or `run-android` unchanged, and
so does every argument after it:

```bash
npm run ios -- --device "My iPhone"
```

`--mode Release` on iOS and `--mode release` on Android run the app as your
users get it. It then has its JavaScript inside, so Metro does not start.

## When a step fails

The command stops at the first step that fails and exits `1`.

- A tool it started failed or could not start: `COMMAND_FAILED`. The tool's
  own output, printed above the error, says why.
- `react-native` is not in `node_modules`: `DEPENDENCIES_NOT_INSTALLED`. Run
  `npm install` first.
- Step 1 fails with the codes of [`build`](/cli/build#when-a-step-fails),
  such as `CONFIG_INVALID`.

## What it does not do

- It does not start the app on the web or Apple TV. Build them with
  [`build web`](/cli/build) and [`build tvos`](/cli/build#apple-tv).
- It does not make a store build. Use [`build`](/getting-started/release).
- It does not run in an app without a `crosstive.json`. An app whose native
  projects you maintain by hand keeps React Native's own commands.

## Output

With `--json`, the tools' output goes to stderr, and stdout holds one object
when the app has started: the platform and the files step 1 changed.

```json
{
  "ok": true,
  "data": {
    "platform": "ios",
    "changes": [{ "path": "ios/MyApp/Info.plist", "change": "updated" }]
  }
}
```
