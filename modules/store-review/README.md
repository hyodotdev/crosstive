# @crosstive/store-review

The App Store and Google Play rating prompts, and a link to the app's store
page, implemented in Swift with StoreKit and in Kotlin with the Play In-App
Review API.

**Works on:** iOS, Android.

```ts
import { StoreReview } from "@crosstive/store-review";

// After a good moment, such as a finished task. The store decides whether it shows.
await StoreReview.request();

// From a "Rate this app" button.
await StoreReview.openStorePage({
  appStoreIdIOS: "1234567890",
  writeReview: true,
});
```

## Install

```bash
npx crosstive add store-review
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/store-review). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/store-review/generated/reference.md),
which is generated from the module's Rust spec.
