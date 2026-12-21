# @crosstive/firebase-crashlytics

Firebase Crashlytics: native crashes, JavaScript errors with their stacks, log
lines, a user ID, and keys, reported to the Crashlytics console. Implemented in
Swift and Kotlin on Firebase's SDK, configured from `crosstive.json` without
`GoogleService-Info.plist` or `google-services.json`.

**Works on:** iOS, Android.

```ts
import { FirebaseCrashlytics } from "@crosstive/firebase-crashlytics";

FirebaseCrashlytics.log("Opened the cart");
await FirebaseCrashlytics.setUserId(account.id);
await FirebaseCrashlytics.recordError({
  name: error.name,
  message: error.message,
  stack: error.stack,
});
```

## Install

```bash
npx crosstive add firebase-crashlytics
npm install
```

Set the four Firebase keys under `ios.infoPlist` and the three under
`android.values` in `crosstive.json`, add the Android mapping file ID with the
Firebase CLI, and build the app again. The
[documentation](https://crosstive.hyo.dev/modules/firebase-crashlytics) lists
each key, how to report uncaught JavaScript errors, how to upload dSYMs and R8
mappings with each release, and how to ask for consent before collecting. Every
member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/firebase-crashlytics/generated/reference.md),
which is generated from the module's Rust spec.
