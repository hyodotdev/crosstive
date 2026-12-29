---
title: StoreReview
description: The App Store and Google Play rating prompts, and a link to the app's store page, implemented in Swift with StoreKit and in Kotlin with the Play In-App Review API.
generated: api store-review
---

```bash
npx crosstive add store-review
```

```ts
import { StoreReview } from "@crosstive/store-review";

// After a good moment in the app. The store decides whether the prompt shows.
await StoreReview.request();

// From a "Rate this app" button: the store page, with the review form on iOS.
await StoreReview.openStorePage({
  appStoreIdIOS: "1234567890",
  writeReview: true,
});
```

## Setup

Nothing in `crosstive.json`. On Android the module brings Google's
`com.google.android.play:review` library into the app.

`openStorePage` on iOS needs the app's **Apple ID**, a number such as
`1234567890`. An app cannot read it from the device. Find it in
[App Store Connect](https://appstoreconnect.apple.com) under your app,
**General > App Information > Apple ID**, or at the end of the app's App
Store link (`apps.apple.com/app/id1234567890`). Keep it in your own code, as
the examples below do. Android opens the page of the app's package name and
ignores `appStoreIdIOS`.

## What `request` does

`request` asks the store to show its rating prompt over the app: the App
Store's on iOS, Google Play's card on Android. The user rates without leaving
the app.

**Neither store tells the app whether the prompt showed or what the user
did.** `request` resolves when the store took the request, also when it chose
not to show anything. So:

- call it after a good moment, such as a finished task, never from a button:
  a button that often does nothing looks broken;
- do not ask "Do you like the app?" before it, or show anything over the
  prompt. Google's guidelines forbid both;
- send a "Rate this app" button to `openStorePage` instead.

Each store limits how often the prompt shows:

| Store       | Limit                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App Store   | At most three times in 365 days for each app, and never when the user turned off **In-App Ratings & Reviews** in **Settings > App Store**.                        |
| Google Play | A time-bound quota Google does not publish and may change. A second call within about a month may show nothing. A user who already reviewed the app sees nothing. |

## Ask after the third finished task

Count the good moments with [`@crosstive/kv`](/modules/kv) and ask once, at
the third:

This example also uses [Kv](/modules/kv).

```bash
npx crosstive add kv
```

```ts
import { Kv } from "@crosstive/kv";
import { StoreReview, StoreReviewError } from "@crosstive/store-review";
import { Platform } from "react-native";

const COUNT = "store-review.finished-tasks";
const canReview =
  Platform.OS === "android" || (Platform.OS === "ios" && !Platform.isTV);

export async function taskFinished(): Promise<void> {
  const count = Number(Kv.get(COUNT) ?? "0") + 1;
  Kv.set(COUNT, String(count));
  if (count !== 3 || !canReview) return;
  try {
    await StoreReview.request();
  } catch (error) {
    if (!(error instanceof StoreReviewError)) throw error;
    // busy: the app left the screen. unavailable: no Google Play on this device.
    if (error.code === "failed") console.warn("Store review failed", error);
  }
}
```

Call `taskFinished()` where the task ends, after its success screen is on
screen. The prompt is not part of the task, so do not wait for it there.

## A "Rate this app" button

`openStorePage` opens the app's page in the store app, where it always works.
With `writeReview: true` the App Store opens its review form; Google Play has
no such form and opens the page.

```tsx
import { StoreReview, StoreReviewError } from "@crosstive/store-review";
import { Alert, Button, Platform } from "react-native";

// App Store Connect > your app > General > App Information > Apple ID.
const APP_STORE_ID = "1234567890";

export function RateThisApp() {
  const rate = async () => {
    try {
      await StoreReview.openStorePage({
        appStoreIdIOS: APP_STORE_ID,
        writeReview: true,
      });
    } catch (error) {
      if (!(error instanceof StoreReviewError)) throw error;
      if (error.code === "busy") return; // the app is not on screen
      Alert.alert("Could not open the store");
    }
  };
  // Neither has a page in a store to open.
  if (Platform.OS === "web" || Platform.isTV) return null;
  return <Button title="Rate this app" onPress={rate} />;
}
```

## Testing the prompt

| Build                                  | iOS                                                  | Android                                                                                                               |
| -------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Development build, simulator or device | The prompt always shows. Submitting it does nothing. | No prompt and no error: the app was not installed from Google Play.                                                   |
| TestFlight                             | No prompt and no error.                              | Not applicable                                                                                                        |
| Internal test track                    | Not applicable                                       | The prompt shows with no quota, for a tester account that installed the app from Google Play and has not reviewed it. |
| Internal app sharing                   | Not applicable                                       | The prompt shows; its submit button is disabled.                                                                      |
| App Store or Google Play release       | Within the limits above.                             | Within the limits above.                                                                                              |

On Android, a build you install from Android Studio after the tester account
installed the app once from the internal test track also shows the prompt. The
account must be the primary one selected in the Play Store, and a work account
protected by its organization gets no prompt.

## Errors

| Code            | `request`                                                                                                   | `openStorePage`                                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `busy`          | The app is in the background, so there is no screen to show the prompt over.                                | The same.                                                                                                                      |
| `unavailable`   | Android: the device has no Google Play Store. Apple TV and the web: always.                                 | iOS: the system opened nothing. Android: neither the Play Store nor a browser can open the page. Apple TV and the web: always. |
| `invalid-input` | Not used.                                                                                                   | iOS: `appStoreIdIOS` is missing or not all digits.                                                                             |
| `failed`        | Android: Google Play failed. The message is Google's error code, such as INVALID_REQUEST or INTERNAL_ERROR. | Not used.                                                                                                                      |

## Platform notes

- **iOS 16 and later** use StoreKit's `AppStore.requestReview(in:)`; iOS 15
  uses `SKStoreReviewController.requestReview(in:)`. Both show the prompt in
  the window scene on screen, also while a system alert covers it.
- **The App Store page opens in the App Store app.** Where the App Store is
  missing, such as on the simulator, Safari opens the same link.
- **Android opens the Play Store app** with a `market://` link, and the
  `https://play.google.com` page in a browser when the Play Store is missing.
  A package name that is not on Google Play shows the store's "not found"
  page.
- **A second `request` on Android** while one runs waits for it and resolves
  without asking Google Play again.
- **On Apple TV and the web** both members reject with `unavailable`.
