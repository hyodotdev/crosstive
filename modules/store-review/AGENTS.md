# StoreReview Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to StoreReview.

- **Neither store says whether the prompt showed.** `request` resolves once the
  store took the request: on iOS when StoreKit was called, on Android when the
  review flow ended. Do not add a result the platforms cannot give.
- **iOS uses `AppStore.requestReview(in:)` from iOS 16** and
  `SKStoreReviewController.requestReview(in:)` only below it. The scene is the
  foreground one, also while a system alert makes it inactive; without one
  both members fail with `busy`.
- **Android asks Google Play once at a time.** A `request` while another runs
  waits for it and resolves without asking again.
- **`openStorePage` on Android** tries `market://` in the Play Store app, then
  the `https://play.google.com` page in a browser. It needs no `<queries>`
  entry, because it starts the activity and catches `ActivityNotFoundException`
  instead of resolving it first.
- **Verify the prompt** on iOS in a development build (it always shows, and
  submits nothing) and on Android with an app installed from an internal test
  track or internal app sharing. A sideloaded Android build gets no prompt and
  no error.
