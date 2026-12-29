---
title: FirebaseCrashlytics
description: Firebase Crashlytics on iOS and Android, implemented in Swift and Kotlin on Firebase's SDK and configured from crosstive.json without Google's config files. Native crashes, JavaScript errors with their stacks, logs, user IDs, and keys.
generated: api firebase-crashlytics
---

```bash
npx crosstive add firebase-crashlytics
```

```ts
import { FirebaseCrashlytics } from "@crosstive/firebase-crashlytics";

FirebaseCrashlytics.log("Opened the cart"); // shown with the next report
await FirebaseCrashlytics.setUserId("user-42");
try {
  JSON.parse("{");
} catch (error) {
  const { name, message, stack } = error as Error;
  await FirebaseCrashlytics.recordError({ name, message, stack });
}
```

The Crashlytics console then shows the app's native crashes and the
JavaScript errors you report, each with the log lines, user ID, and keys set
before it. Reports reach Firebase the next time the app starts.

## Setup

**1. Firebase console.** In one Firebase project, add an iOS app with the
app's bundle ID and an Android app with its package name, and open
**Crashlytics** in the console once. Download each app's config file only to
copy values from it; the app does not ship the files.

| `crosstive.json` key              | Copied from                                                       |
| --------------------------------- | ----------------------------------------------------------------- |
| `ios.infoPlist.FirebaseAppID`     | GOOGLE_APP_ID in `GoogleService-Info.plist`                       |
| `ios.infoPlist.FirebaseAPIKey`    | API_KEY in `GoogleService-Info.plist`                             |
| `ios.infoPlist.FirebaseProjectID` | PROJECT_ID in `GoogleService-Info.plist`                          |
| `ios.infoPlist.FirebaseSenderID`  | GCM_SENDER_ID in `GoogleService-Info.plist`                       |
| `android.values.google_app_id`    | `client[].client_info.mobilesdk_app_id` in `google-services.json` |
| `android.values.google_api_key`   | `client[].api_key[0].current_key` in `google-services.json`       |
| `android.values.project_id`       | `project_info.project_id` in `google-services.json`               |

In `google-services.json`, use the `client` entry whose
`client_info.android_client_info.package_name` is the app's. The same keys
serve [`@crosstive/firebase-messaging`](/modules/firebase-messaging); set them
once.

**2. `crosstive.json`.**

```json
{
  "ios": {
    "infoPlist": {
      "FirebaseAppID": "1:<project number>:ios:<app hash>",
      "FirebaseAPIKey": "<ios api key>",
      "FirebaseProjectID": "<project id>",
      "FirebaseSenderID": "<project number>"
    }
  },
  "android": {
    "values": {
      "google_app_id": "1:<project number>:android:<app hash>",
      "google_api_key": "<android api key>",
      "project_id": "<project id>"
    }
  }
}
```

A build without the three `android.values` fails with `ANDROID_VALUE_MISSING`.
Without the four iOS keys, or with the Android values set to empty text,
Firebase does not start and every member that returns a promise rejects with
`not-configured`.

Then build the app again. Crashlytics starts with the app on both platforms,
before any JavaScript runs.

**3. Upload symbols with each release.** Without them the console shows
addresses and obfuscated names instead of your functions.

- **iOS:** upload the archive's dSYMs with `upload-symbols`, which ships in
  Firebase's Swift package. After the app is built, it is at
  `SourcePackages/checkouts/firebase-ios-sdk/Crashlytics/upload-symbols` in
  the app's DerivedData folder (by default
  `~/Library/Developer/Xcode/DerivedData/<app>-<hash>/`):

  ```bash
  "$DERIVED_DATA/SourcePackages/checkouts/firebase-ios-sdk/Crashlytics/upload-symbols" \
    --app-id "1:<project number>:ios:<app hash>" --platform ios \
    ~/Library/Developer/Xcode/Archives/<date>/<app>.xcarchive/dSYMs
  ```

  The Firebase CLI does not upload dSYMs. The console takes a zip of them
  under **Crashlytics > dSYMs**.

- **Android with `android.minify`:** after the release build, upload R8's
  mapping. Every build gives its mapping file a new ID, which the app carries
  and the build writes to `build_ids.xml`, where the upload reads it:

  ```bash
  npx firebase-tools crashlytics:mappingfile:upload \
    --app="1:<project number>:android:<app hash>" \
    --resource-file=android/app/build/generated/res/writeReleaseBuildIds/values/build_ids.xml \
    android/app/build/outputs/mapping/release/mapping.txt
  ```

  Upload before you build again: the next build replaces the ID. A build that
  does not shrink has no mapping to upload.

## Report JavaScript errors

Native crashes are reported without code. A JavaScript error that nothing
catches reaches React Native's global handler; report it there, then hand it
to the handler React Native set, which shows the error screen in development
and closes the app after a fatal error in a release build.

```ts
// crash-reporting.ts, imported first in index.js: import "./crash-reporting";
import { FirebaseCrashlytics } from "@crosstive/firebase-crashlytics";

const previous = ErrorUtils.getGlobalHandler();
ErrorUtils.setGlobalHandler((error, isFatal) => {
  const reported = error instanceof Error ? error : new Error(String(error));
  FirebaseCrashlytics.recordError({
    name: reported.name,
    message: reported.message,
    stack: reported.stack,
    fatal: isFatal,
  })
    .catch((failure) => console.warn("Crashlytics did not record", failure))
    .finally(() => previous(error, isFatal));
});
```

Waiting for `recordError` before calling the previous handler lets Firebase
write the error before a fatal one closes the app.

**Rejected promises are not covered.** React Native 0.88 has no public hook
for a promise rejection that nothing handles; it tracks them only in
development, through Hermes's internal API. Report an error where you catch
it:

```ts
try {
  await checkout(cart);
} catch (error) {
  if (error instanceof Error) {
    await FirebaseCrashlytics.recordError({
      name: error.name,
      message: error.message,
      stack: error.stack,
    });
  }
  showCheckoutFailed();
}
```

### Reading the JavaScript frames

The module reads the frames from `stack`, in the formats of Hermes
(`at name (file:line:column)`, also `address at`) and JavaScriptCore
(`name@file:line:column`). Each frame shows as `name (column C)` in `file`
at `line`.

Crashlytics does not apply JavaScript source maps. A release build runs one
minified bundle, so its frames read like `handle (column 48213)` in
`index.android.bundle` at line 1. To find the source line, keep the source
map of each release build and give `metro-symbolicate` the frame's line and
column:

```bash
npx metro-symbolicate index.android.bundle.map 1 48213
```

A release Android build writes the map to
`android/app/build/generated/sourcemaps/react/release/index.android.bundle.map`.
On iOS, React Native's bundling step writes it when the archive build runs
with the environment variable SOURCEMAP_FILE set to a path, such as
`SOURCEMAP_FILE=$PWD/main.jsbundle.map xcodebuild archive ...`. A development
build reports the bundle URL and source lines, which need no map.

## Ask before collecting

To send reports only after the user agrees, turn collection off in
`crosstive.json`. Crashes and recorded errors then wait on the device.

- **iOS:** `"ios": { "infoPlist": { "FirebaseCrashlyticsCollectionEnabled": false } }`
- **Android:** `"android": { "metaData": { "firebase_crashlytics_collection_enabled": "false" } }`

Then act on the answer:

```ts
import { FirebaseCrashlytics } from "@crosstive/firebase-crashlytics";

export async function answerCrashReporting(agreed: boolean) {
  await FirebaseCrashlytics.setCollectionEnabled(agreed); // kept for later starts
  if (agreed) {
    await FirebaseCrashlytics.sendUnsentReports(); // what waited until now
  } else if (await FirebaseCrashlytics.hasUnsentReports()) {
    await FirebaseCrashlytics.removeUnsentReports();
  }
}
```

`setCollectionEnabled` overrides the `crosstive.json` value and persists. Firebase
applies it fully at the next start. With collection off, `sendUnsentReports`
sends what waits once; `hasUnsentReports` answers `false` after it or after
`removeUnsentReports`.

## Test the setup

In a release build, and on iOS with the app started without Xcode's debugger,
which would catch the crash itself, call:

```ts
FirebaseCrashlytics.crash();
```

The app closes. Start it again: `didCrashLastRun()` resolves `true`, and the
crash appears in the console within a few minutes. Remove the call before you
ship.

## What you get

- **`recordError`** records a non-fatal issue named after `name` with
  `message`, the frames of `stack`, and the log, user ID, and keys set so far.
  An error without `stack` has no frames.
- **`fatal: true`** adds the key `fatal` with the value `true`. Neither SDK
  records a fatal error through its public API, so the console lists it with
  the non-fatal issues; filter by the key. On iOS the key stays on every
  report of that run, which normally ends with the fatal error.
- **`log`** adds a line to the log of the next report; Crashlytics keeps the
  newest 64 kB. Lines written before Firebase started on iOS are kept and
  added in order.
- **`setUserId`** sets the ID reports carry; `null` removes it. Use an ID from
  your own system, not a name or an email address.
- **`setAttributes`** sets keys that every later report carries, up to 64;
  Crashlytics ignores keys beyond that and cuts keys and values at 1024
  characters.
- **`didCrashLastRun`** tells whether the previous run crashed, such as to ask
  the user for feedback.

## Errors

| Code             | When                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `not-configured` | The Firebase keys are missing from `crosstive.json`.                                          |
| `failed`         | On Android, Crashlytics could not tell whether reports wait. `message` says what it reported. |

`log` and `crash` return nothing: without the Firebase keys, `log` drops the
line.

## Platform notes

- **Android names a JavaScript error after the module's class
  `JavaScriptError`**, with `name: message` as its message; iOS names the
  issue after `name`.
- **Android reports frames with `JavaScript` before the function**, as
  `JavaScript.handle (column 48213)`, because each Android frame names a class.
- **iOS keeps recorded errors in a ring buffer** until the next start; when
  many errors arrive in one run, the oldest are dropped.
- **Both SDKs share Firebase with other modules.** The first Firebase module
  that runs configures Firebase from the same keys.
- **On Apple TV and the web** every member that returns a promise rejects with
  `unavailable`; `log` and `crash` do nothing.
