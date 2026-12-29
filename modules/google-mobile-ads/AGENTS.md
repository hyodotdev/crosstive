# GoogleMobileAds Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to GoogleMobileAds.

- **SDKs.** iOS: Google Mobile Ads 13.13.0 and User Messaging Platform 3.1.0
  through Swift Package Manager (`crosstive-module.json` `ios.packages`).
  Android: the GMA Next-Gen SDK
  (`com.google.android.libraries.ads.mobile.sdk:ads-mobile-sdk`) 1.7.0 and
  UMP 4.0.0. Google calls Next-Gen its preferred Android SDK and deprecates
  `play-services-ads` on 2027-06-30; Next-Gen covers every format the spec
  has, needs minSdk 24 and compileSdk 35, and is built with Kotlin 1.9,
  which React Native's Kotlin 2.2 reads.
- **No app ID never crashes the app.** iOS 13.13.0 checks
  `GADApplicationIdentifier` at `UIApplicationDidFinishLaunching` and raises
  `GADInvalidInitializationException` without it, unless `Info.plist` sets
  `GADDelayInitialization` to `true` (read from `+[GADApplication load]` in
  the binary; Google does not document the key). The module sets it in
  `ios.infoPlist`, so the SDK runs nothing until `start`. Both platforms read
  the ID themselves (`Info.plist`, application `<meta-data>`), check it looks
  like `ca-app-pub-…~…`, and throw `not-configured` before touching an SDK.
  Android passes the ID to `InitializationConfig` and to UMP's
  `setAdMobAppId`.
- **`SKAdNetworkItems` is the app's.** A fixed module value would fail the
  build of any app that adds a mediation network's IDs (`ios.infoPlist`
  values must be equal), and Google's list changes. The docs page shows it.
- **One start.** `start` is single-flight and idempotent. Views register with
  `Ads.whenStarted` and load only after it, so a screen can render them before
  consent is settled. `load` and `openAdInspector` start the SDK themselves.
  Android's SDK rejects calls before `initialize`, so `configure` stores the
  settings and `start` applies them.
- **Full-screen ads** are one slot per unit ID. When two `load` calls of a
  unit overlap, each resolves or rejects with its own result, and the slot
  keeps the ad of the newest call that succeeded: a newer success replaces an
  older one whenever it finishes, an older success never replaces a newer
  one, and a failure leaves the slot as it was. So after any `load`
  resolves, `isLoaded(unit)` is `true` until `show`, expiry, or a JavaScript
  reload. Every `load` gets a number from one counter that a reload never
  resets; a reload marks every number so far as dropped, so a load the old
  JavaScript started (with its `rewardUserId`) never fills a slot of the new
  one. `show` removes the slot first, so the next ad can load
  while one shows, and resolves at dismissal with what the reward handler
  stored. Expiry is Google's: 4 hours for app open, 1 hour for the rest.
  A single `presenting` flag makes ads, consent forms, and the inspector
  mutually exclusive (`busy`).
- **Android callbacks arrive on a background thread** (Next-Gen); every one is
  posted to the main thread before it touches state or a view.
- **Banners.** Adaptive sizes come from the view's width, so nothing loads
  until React gives one; a width change reloads after 300 ms. Next-Gen's
  `AdView` has no pause or resume (it stops refreshing off screen), so
  Android only destroys the banner on `ON_DESTROY` or removal.
- **An ad view keeps its ad while it is off screen.** A list that clips
  rows detaches them from the window but keeps them, so window detach is not
  a drop. A view goes when the runtime takes it out of its container (the
  component unmounted, moved to another container, or the JavaScript
  reloaded): iOS on `willMove(toSuperview: nil)`, Android through the
  container's hierarchy listener (`Ads.releaseOnRemoval`), which also fires
  when the container itself was already detached.
- **Native ads** are laid out in code inside Google's `NativeAdView`: "Ad"
  badge, headline, advertiser, body, icon, store, price, call to action, and
  for `medium` a `MediaView` at least 120 points high. AdChoices is left to
  the SDK (top right). `small` has no media view, like Google's small template.
  `videoMuted` applies at load: Google's mute call works only with custom
  controls.
- **Verify:** type-check Swift against the GoogleMobileAds and
  UserMessagingPlatform simulator xcframeworks for iOS 15.1 and the latest
  SDK; compile Kotlin with `-Werror`; then run the conformance suite on
  devices with Google's sample app IDs.
- **iOS registers only the native ad's visible parts.** Google's validator, which
  opens over a test ad, counts a hidden label as one on top of another. Open the
  sample and read it after a layout change.
- **A view that starts without a height stays blank on Android**, so the examples
  start at 1.
