---
title: crosstive add
description: Add official modules to an app, pinned to the one version Crosstive releases everything at.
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

Writes each module into the `dependencies` of `package.json` at the version
of the app's `crosstive`. The runtime, the CLI, and every official module are
released together at one version, so that is the version each module was
built for; you choose modules, never their versions.

- `router` and `ui` work like a module's name: they add
  [`@crosstive/router`](/guides/navigation) and [`@crosstive/ui`](/ui), the second
  with `@crosstive/haptics`, which it uses. When the app has none, both bring
  `react-native-safe-area-context`, and `router` brings `react-native-screens`.
- Every Crosstive package the app already has moves to that version too. One installed from a file or a workspace stays.
- An app without `crosstive` gets it too, at the same version. An app with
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
