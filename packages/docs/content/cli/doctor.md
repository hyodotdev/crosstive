---
title: crosstive doctor
description: Check the tools and the project, with a stable ID for every problem found.
generated: flags doctor, findings
---

```bash
npx crosstive doctor
```

```text
error modules/ios-info-plist-key-missing crosstive.json
  @crosstive/device needs `NSFaceIDUsageDescription` in Info.plist.
  Fix: Add `NSFaceIDUsageDescription` under `ios.infoPlist` in crosstive.json with the text iOS shows the user, then build the app again.
1 error, 0 warnings.
```

- **In an app**, it checks the tool versions, the New Architecture setting,
  `crosstive.json`, the native projects, and the installed modules.
- **In a repository with `modules/`**, it checks the specs and the generated
  files.

It writes nothing and runs no build.

## Errors and warnings

- An **error** is something the project proves: two files disagree, or a
  version is outside the range it must be in. Errors make the command exit
  `1`.
- A **warning** is something the project suggests but cannot settle. Warnings
  never change the exit code.

## Checks that could not run

A check that cannot run on this machine is not reported as passed. It is
listed under `notCheckedLocally` with the finding it would have reported and
the reason: a tool that is not installed, an `ios/` directory that does not
exist yet. Read that list even when the exit code is `0`.

## Where the required versions come from

- **Node.js and the JDK** are read from the React Native your app installs, so
  they follow a React Native upgrade.
- **Xcode** must be 26.4 or newer, which the Swift code of Crosstive needs, or
  newer than that when your React Native asks for it.
- **CocoaPods** must be 1.13 or newer, and not 1.15.0 or 1.15.1, as React
  Native's own template requires. An app that builds with SwiftPM skips this
  check, which is then listed under `notCheckedLocally`.
- **The NDK** is the `ndkVersion` in your app's `android/build.gradle`.

## Output

```json
{
  "ok": true,
  "data": {
    "errorCount": 1,
    "warningCount": 0,
    "findings": [
      {
        "id": "modules/ios-info-plist-key-missing",
        "level": "error",
        "file": "crosstive.json",
        "message": "@crosstive/device needs `NSFaceIDUsageDescription` in Info.plist.",
        "fix": "Add `NSFaceIDUsageDescription` under `ios.infoPlist` in crosstive.json with the text iOS shows the user, then build the app again."
      }
    ],
    "notCheckedLocally": []
  }
}
```

A finding may also carry `line`, and `expected` and `actual` when the check
compares two values. An ID never changes meaning and is never reused, so a
script can match on it.
