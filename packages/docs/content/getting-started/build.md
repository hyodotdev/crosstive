---
title: What a build does
description: What crosstive build and crosstive run write into ios/, android/, and web/, what they own, and when a change needs a new build.
---

Building is one step. `npm run ios`, `npm run android`, and `npm run web`
each write the native project for their platform, resolve its libraries, and
compile, in that order; nothing has to be run first.

| You changed                                            | What it needs                 |
| ------------------------------------------------------ | ----------------------------- |
| JavaScript or TypeScript, or an image you `require`    | Nothing: it reloads           |
| `crosstive.json`, or an icon, font, or file it names   | A new build                   |
| A module you added, removed, or upgraded               | A new build, after an install |
| Something in [`native/`](/getting-started/native-code) | A new build                   |

A new build is the same command again: `npm run ios`, `npm run android`, or
`npm run web`. An app on react-native-tvos also has `tvos/`, the iOS project
built for Apple TV; see [Apple TV](/cli/build#apple-tv).

## What it reads

- **`crosstive.json`**: the app name, display name, version, identifiers, and
  the text of iOS permission prompts. The
  [key table](/cli/build#keys) lists every key.
- **`native/`**, when the app has one: your own Swift and Kotlin, manifest
  entries, and resources. See
  [Add native code and SDKs](/getting-started/native-code).
- **Installed modules**: each module ships a description of its API that
  records what a member needs. A build adds the Android permissions and
  checks that you supplied the text for each iOS key. On the web it loads every
  installed module before the app starts.

Writing the native project runs no code from a module and nothing from the
network.

## What it owns

A build writes a record, `.crosstive-native.json`, into each native
directory: the list of files it wrote.

- A file on that list is replaced when it differs. **An edit you make to it is
  lost on the next build.**
- A file not on the list is never touched: `Pods/`, build output,
  `local.properties`, and anything you add.
- A native directory with no record is refused. Crosstive does not adopt a
  project it did not create.

There is no plugin or patch step. A native change `crosstive.json` cannot
express goes in [`native/`](/getting-started/native-code), which you own and
a build only reads.

So `ios/` and `android/` can be deleted and built again at any time. Commit
them, or leave them out of Git. In an app that
[builds with CocoaPods](/cli/build#swiftpm-or-cocoapods), if you leave
`ios/` out, keep `Podfile.lock` and `.crosstive-native.json`: the first pins
the pods, and the second lets a build write around it. After a pull, the next
build replaces an Xcode project made from older settings.

## Build in Xcode or Android Studio

Xcode and Android Studio compile the project as it is; they do not write it.
A build started there checks the project first, and stops with
`ios/ is out of date` or `android/ is out of date` when a change from the
table above has not reached it. Make the project current, then build again:

```bash
npx crosstive build ios --no-compile
npx crosstive build android --no-compile
```

`--no-compile` writes the native project, resolves its libraries, and stops.

The check reads `crosstive.json` the way a build does. When a value there is
a `${env.NAME}` that the IDE does not have, the check cannot run: it prints a
warning and the build goes on.

## In CI

`--check` writes nothing and exits `1` when a file would change:

```bash
npx crosstive build ios --check
npx crosstive build android --check
```

Run it in CI when `ios/` and `android/` are in Git, to catch a
`crosstive.json` change that was committed without them, or a hand edit to a
written file.

## Starting over

`--clean` deletes the native directory before writing it. It is destructive
and needs `--yes`:

```bash
npx crosstive build ios --no-compile --clean --yes
```

## The commands

- **Run on a simulator, emulator, or device:** `npm run ios` and
  `npm run android`, which are [`crosstive run`](/cli/run).
- **The web:** `npm run web`, which is [`crosstive build web`](/cli/build).
- **A store build:** [`crosstive build`](/cli/build) with the release mode;
  see [Build for the stores](/getting-started/release).
- **Apple TV:** `npx crosstive build tvos`; see
  [Apple TV](/cli/build#apple-tv).
