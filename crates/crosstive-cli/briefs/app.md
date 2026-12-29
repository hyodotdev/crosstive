# Crosstive brief: app developer

You are working in a React Native app that uses Crosstive. Crosstive modules
are npm packages whose API is specified in Rust and generated into TypeScript,
C++, Swift, and Kotlin. They are C++ TurboModules and need the React Native
New Architecture.

## What you run

| Goal                                        | Command                                                     |
| ------------------------------------------- | ----------------------------------------------------------- |
| Create an app                               | `npx crosstive create <dir>`                                |
| Run the app on a simulator or device        | `npx crosstive run ios` or `npx crosstive run android`      |
| Build the app, or the web bundle            | `npx crosstive build <android\|ios\|tvos\|web>`             |
| Add a module                                | `npx crosstive add <name>`, install, then run the app again |
| See installed modules and what they require | `npx crosstive modules list --json`                         |
| Check the tools and the project             | `npx crosstive doctor --json`                               |
| Read a command's flags                      | `npx crosstive schema <command> --json`                     |
| Read the `crosstive.json` keys              | `npx crosstive schema config`                               |

`run` and `build` write the native project, resolve its libraries, and start
React Native's own tools; there is no separate step before a build. In an app
from `create`, `npm run ios`, `npm run android`, and `npm run web` are these
commands, and `npm start` is Metro. Crosstive has no `submit` command, no dev
client, and no cloud service.

## Where a change goes

| The app needs                                                                         | Put it in                                                                                              |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A screen                                                                              | A file under `app/`: `@crosstive/router` shows it at the URL of its path                               |
| A button, field, sheet, dialog, icon, or chart                                        | A component of `@crosstive/ui`: `npx crosstive add ui`, then the setup on https://crosstive.hyo.dev/ui |
| A name, icon, splash screen, URL scheme, permission text, entitlement, or config file | A key of `crosstive.json`                                                                              |
| Swift or Kotlin that runs at startup, an Android manifest entry, or a resource        | `native/`, beside `crosstive.json`                                                                     |
| A phone feature                                                                       | An official module: `npx crosstive add <name>`                                                         |
| Another React Native library                                                          | Install it and run the app again; its native setup goes in the two above                               |

Nothing goes in `ios/`, `android/`, or `web/`: a build writes them. Every
source file under `app/` is a screen, so components, hooks, and stores go
outside it. The label under the app icon is `displayName`; `name` is the
project's name, which `index.js` registers, so do not change it for a label.

## Rules

- **`crosstive.json` drives the native projects.** A build writes its
  platform's directory, `ios/`, `android/`, or `web/`, from it and from the
  installed modules. Change the app name, identifiers, versions, and
  `Info.plist` texts there, then build each platform again. Do not edit files
  a build wrote; the next one replaces them.
- **JavaScript changes need no build; native changes do.** A new module, a
  new asset `crosstive.json` names, or a changed setting reaches the app on
  the next `crosstive run` or `crosstive build`.
- **This is not an Expo app.** There is no `app.json`, `expo` package, config
  plugin, Expo Go, or EAS. Do not install a package that imports `expo` or
  `expo-modules-core`; use the official module, or a React Native library
  that supports the New Architecture. Import `Link`, `Stack`, `Tabs`,
  `useRouter`, and `useLocalSearchParams` from `@crosstive/router`.
- **A path is checked against the files.** When a new `href` does not compile,
  add its file under `app/`; Metro, or any build, then updates
  `crosstive-routes.d.ts`. Do not edit that file or cast the path to get past
  the error.
- **A build in Xcode or Android Studio that stops with `ios/ is out of date`
  or `android/ is out of date`** needs `npx crosstive build ios --no-compile`
  or `npx crosstive build android --no-compile`, then the same build again.
- **`${env.NAME}` in `crosstive.json` is an environment variable.** A build
  reads no `.env` file, and one that is not set fails with `CONFIG_INVALID`.
  The value ends up in the app, so it is not a place for a secret.
- **The web has no dev server.** `npx crosstive build web` bundles the app
  into `web/dist/`; serve that directory, and build again after a change. With
  `web.output` set to `static` or `server`, screens are also drawn on a server,
  so call modules and read `window` in an effect. Where a
  platform lacks a module's member, a value is `null`, an event never fires, and
  a Promise rejects with `unavailable`; handle those instead of checking
  `Platform.OS`.
- **An app whose `ios/` and `android/` Crosstive did not create builds with
  React Native's own commands.** Autolinking installs the modules. Add the
  `Info.plist` keys `doctor` reports by hand.
- **Never invent a usage description.** When a build or `doctor` reports
  `IOS_INFO_PLIST_KEY_MISSING` or `modules/ios-info-plist-key-missing`, ask the
  developer for the text iOS should show, and do not copy the example text of
  a docs page. A module needs its key as soon as it is installed, also when
  the app calls no member that uses it. When you cannot ask, leave the key
  unset, finish the rest, and report it: until it is set, `doctor` and every
  iOS build exit with code 1 and `ios/` is not written, so no other change
  reaches iOS either. Android and the web are not blocked.
- **`--clean` and writing into a non-empty directory are destructive.** They
  need `--yes`; without it the command exits with code 3. Ask before passing it.
- **Add modules with `npx crosstive add <name>`**, not with a version you
  pick: it takes the newest one built for the app's `crosstive`. A module built
  for another fails `doctor` with `modules/runtime-version-mismatch`. The last
  number of two packages may differ.
- **Do not write a Crosstive module inside the app.** When no installed or
  official module has the API the app needs, say so and suggest an issue or
  a pull request at https://github.com/hyodotdev/crosstive. Every module is
  maintained there.
- **Do not edit generated files** in a module package (`src/index.ts`,
  `types/index.d.ts`, `generated/`). Import the module and call it.
- **Read `notCheckedLocally`** in `doctor --json` even when the exit code is 0:
  it lists the checks this machine could not run.

## Reading results

- `--json` prints exactly one object: `{"ok": true, "data": ...}` or
  `{"ok": false, "error": {"code", "message"}}`. Match on `error.code` and on
  finding `id`, never on message text.
- Exit codes: `0` success; `1` failure, a `doctor` error, or `--check` drift;
  `2` invalid usage; `3` confirmation required.
- `ok` says the command ran, not that the project is fine: `doctor` with
  errors and `--check` with drift print `"ok": true` and exit with code 1.
  Read `errorCount`, `changes`, or the exit code. A `--check` that could not
  compare, such as one stopped by a missing `Info.plist` key, prints
  `"ok": false` with the error's code.
- `build <platform> --check` and `doctor` write nothing and are safe to run at
  any time. `build <platform> --no-compile` writes the native project without
  compiling it, which is enough to clear `native/config-drift`.

## Using a module

```ts
import { Device, DeviceError } from "@crosstive/device";

const model = Device.model(); // synchronous members return directly
const ok = await Device.authenticate("Confirm it is you"); // async members return a Promise
const subscription = Device.onBatteryChanged((state) =>
  console.log(state.level),
);
subscription.remove(); // an event listener is removed through the Subscription it returns
```

A member with a platform suffix (`idfvIOS`, `sdkIntAndroid`) exists on that
platform only. `generated/reference.md` in each module's package lists its
members, errors, and requirements; `types/index.d.ts` has the same as types.

Errors are instances of the module's error class with a stable `code`, which
means the same in every module: `unavailable`, `busy` (the app is not on screen,
or a call is already open), `permission-denied`, `invalid-input`, `not-found`,
`unreadable`, `network`, and `failed`. A sheet the user closes is no error: the
call returns `null`, `false`, or an empty list. Times are in milliseconds.

## Documentation

<https://crosstive.hyo.dev/llms.txt> lists every page with one line on what it
covers, and <https://crosstive.hyo.dev/llms-full.txt> holds their full text.
Read the page for the task before you change the app, and prefer what this
brief and `npx crosstive schema` say when a page and the installed command
differ: they describe the version the app has.
