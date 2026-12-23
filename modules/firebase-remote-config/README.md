# @crosstive/firebase-remote-config

Values that you change in the Firebase console, such as a text, a limit, or whether a feature is on, without a new version of the app. Implemented in Swift and Kotlin on Firebase's SDK, and configured from `crosstive.json` without `GoogleService-Info.plist` or `google-services.json`.

**Works on:** iOS, Android.

```ts
import { FirebaseRemoteConfig } from "@crosstive/firebase-remote-config";

// When the app starts. It uses the values of the last time meanwhile.
FirebaseRemoteConfig.refresh().catch(console.warn);

// Anywhere else, at once. `??` holds the value that counts without Firebase.
export const greeting = () =>
  FirebaseRemoteConfig.text("greeting") ?? "Welcome!";
export const isCheckoutOn = () =>
  FirebaseRemoteConfig.boolean("new_checkout") ?? false;
```

## Install

```bash
npx crosstive add firebase-remote-config
npm install
```

Set the four Firebase keys under `ios.infoPlist` and the three under
`android.values` in `crosstive.json`, and build the app again. The
[documentation](https://crosstive.hyo.dev/modules/firebase-remote-config) lists
each key, when new values count, and how to follow changes while the app runs.
Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/firebase-remote-config/generated/reference.md),
which is generated from the module's Rust spec.
