# FirebaseAnalytics Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to FirebaseAnalytics.

- **No Google config files and no Google Gradle plugins.** Android's
  `FirebaseInitProvider` builds the default app from `google_app_id`,
  `google_api_key`, and `project_id` in `android.values`, and the measurement
  SDK reads `google_app_id` itself; `AnalyticsConnectorRegistrar` is
  `eagerInDefaultApp`, so Analytics starts with the process. iOS reads four
  `Info.plist` keys and calls `FirebaseApp.configure(options:)` on the main
  actor unless the app or another module configured Firebase already;
  `FIRApp.configureCore` starts `FIRAnalytics` for the default app.
- **Starts with the app.** `startsAtLaunch` makes iOS configure Firebase in
  `didFinishLaunching`, so `first_open` and `session_start` are measured. Without
  keys nothing fails at launch: iOS configures nothing, and Android, whose build
  needs the values, gets no default app from blank ones.
- **iOS product `FirebaseAnalyticsCore`**, not `FirebaseAnalytics`: it leaves
  out `GoogleAppMeasurementIdentitySupport` (IDFA) and on-device conversion,
  which change the app's App Store privacy answers. A module cannot pick a
  product by another module's presence, and `crosstive.json` cannot add a
  Swift package, so an app has no way to opt into the IDFA yet.
- **Android keeps Google's default advertising ID collection.** A
  `<meta-data>` in the module's manifest could not be changed by the app:
  `android.metaData` writes no `tools:replace`, so a different value fails the
  manifest merge. The app turns it off with
  `google_analytics_adid_collection_enabled`. The `AD_ID` permission comes
  from `play-services-measurement-api`.
- **Automatic screen reporting is off** (`ios.infoPlist`
  `FirebaseAutomaticScreenReportingEnabled`, manifest
  `google_analytics_automatic_screen_reporting_enabled`): one activity and one
  view controller would be one screen.
- **Rules.** `AnalyticsRules.swift` and `AnalyticsRules.kt` hold the same
  limits and messages; change both and compare their output on the same
  input. Integral numbers go as `Int64`/`Long`, booleans as `1`/`0`, `null`
  is left out (cleared in default parameters). Sources: Google's collection
  limits (support.google.com/analytics/answer/9267744), the SDK headers and
  reference for reserved names, the GA4 ecommerce guide for 200 items.
- **Default parameters are kept across starts**, as both SDKs keep them.
- **Session timeout:** milliseconds in the spec and on Android, where it is
  rounded up so a positive value never becomes 0; iOS takes seconds.
- **`sessionId` is Google's own number of the session**, in seconds since 1970,
  as BigQuery and the Measurement Protocol have it. Never convert it.
- **Ordering.** iOS runs the checks and the SDK call together on the main
  actor, so calls reach Analytics in the order JavaScript made them.
- **Android dependency:** `firebase-analytics` 23.2.0, whose Kotlin metadata
  is 2.2. 24.0.0 is built with Kotlin 2.4 and does not compile with React
  Native's Kotlin 2.2 (`measurement_api.kotlin_module`: incompatible version).
- **Verify** on devices with a Firebase project and DebugView; the
  conformance needs say what the host arranges.
