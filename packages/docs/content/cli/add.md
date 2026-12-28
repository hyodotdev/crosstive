---
title: crosstive add
description: Add official modules to an app, each at its newest version for the app's Crosstive.
generated: flags add
---

```bash
npx crosstive add kv barcode-scanner
```

```text
Added @crosstive/barcode-scanner 0.1.0
Added @crosstive/kv 0.1.0

Set in crosstive.json before you build:
  ios.infoPlist.NSCameraUsageDescription  https://crosstive.hyo.dev/modules/barcode-scanner

Next:
  npm install
  npx crosstive run ios
  npx crosstive run android
  npx crosstive build web
```

Writes each module into the `dependencies` of `package.json`, at its newest version
that was built for the app's `crosstive`. You choose modules, never their versions. A
fix to one module can be released alone, so its last number may be above the one of
`crosstive`: run `add` with its name to get the fix.

- `router` and `ui` work like a module's name: they add
  [`@crosstive/router`](/guides/navigation) and [`@crosstive/ui`](/ui), the second
  with `@crosstive/haptics`, which it uses. When the app has none, both bring
  `react-native-safe-area-context`, and `router` brings `react-native-screens`.
- Every Crosstive package the app already has moves to its newest version too. One
  installed from a file or a workspace stays.
- The versions come from the npm registry, or the one `npm_config_registry` names. When it does
  not answer, `add` takes the version released with `crosstive`, keeps a later fix the
  app has, and says so.
- An app without `crosstive` gets it too, at the version of the command. An app with
  it keeps the range it has.
- `Set in crosstive.json` lists the permission texts and keys the new modules
  need and the app has not set, each with the page that explains it. A build
  without one stops and names it. A module that signs in or talks to a service,
  such as Firebase or Google's ads, also needs keys the build cannot check;
  the **Setup** of its page names them.
- `Next:` names the web build only for an app that has a `web/` directory.
- Only `package.json` changes: the `dependencies` table is rewritten in the
  order npm writes it, and the rest of the file stays as it was.
- It installs nothing. Run the printed steps: the install command for the
  lockfile it found, then [`run`](/cli/run) for each platform this computer
  builds. The build adds what the new modules require to the native project;
  `run ios` is listed on macOS only.
- An app without a `crosstive.json` gets `doctor` instead, which names what
  to add by hand, and on macOS `pod install --project-directory=ios`.

A name that is not an official module fails with `MODULE_UNKNOWN`, and the
message lists the modules there are. A module the app needs and Crosstive
lacks is [an issue or a pull request](/modules#missing-a-module).

## Output

```json
{
  "ok": true,
  "data": {
    "version": "0.1.0",
    "newest": true,
    "changes": [{ "package": "@crosstive/kv", "from": null, "to": "0.1.0" }],
    "configure": [],
    "next": [
      "npm install",
      "npx crosstive run ios",
      "npx crosstive run android",
      "npx crosstive build web"
    ]
  }
}
```

`version` is the app's `crosstive`. `newest` is `false` when the registry did not answer
for every package.
