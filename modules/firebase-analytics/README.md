# @crosstive/firebase-analytics

Google Analytics for Firebase: events with ecommerce items, screen views, a
user ID and user properties, and Google's consent mode. Implemented in Swift
and Kotlin on Firebase's SDK, configured from `crosstive.json` without
`GoogleService-Info.plist` or `google-services.json`. A name or value that
Analytics would drop without a word rejects with `invalid-input` instead.

**Works on:** iOS, Android.

```ts
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";

await FirebaseAnalytics.logEvent("share", {
  content_type: "photo",
  item_id: photo.id,
});
await FirebaseAnalytics.logScreenView("/items/[id]", null);
```

## Install

```bash
npx crosstive add firebase-analytics
npm install
```

Set the four Firebase keys under `ios.infoPlist` and the three under
`android.values` in `crosstive.json`, and build the app again. The
[documentation](https://crosstive.hyo.dev/modules/firebase-analytics) lists
each key, how to report screens from the router, how to wait for consent
before collecting, the advertising ID on each platform, and every limit the
module checks. Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/firebase-analytics/generated/reference.md),
which is generated from the module's Rust spec.
