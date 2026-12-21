# FirebaseCrashlytics Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to FirebaseCrashlytics.

- **No Google config files and no Google Gradle plugins.** Android's
  `FirebaseInitProvider` builds the default app from `google_app_id`,
  `google_api_key`, and `project_id` in `android.values`, and Crashlytics
  starts with the process (`eagerInDefaultApp`). iOS reads four `Info.plist`
  keys and calls `FirebaseApp.configure(options:)` on the main actor unless
  the app or another module configured Firebase already.
- **Starts with the app.** `crosstive-module.json` sets `startsAtLaunch`, so
  the app creates the module in `didFinishLaunching` on the main thread and
  `init()` configures Firebase there; Crashlytics is
  `FIRInstantiationTimingEagerInDefaultApp`, so it starts inside `configure`.
  `log` keeps lines written before the start in order.
- **Android needs `com.google.firebase.crashlytics.mapping_file_id`.**
  `CrashlyticsCore.onPreExecute` throws `IllegalStateException` from
  `FirebaseInitProvider` when the resource is missing and
  `com.google.firebase.crashlytics.RequireBuildId` is not `false`, which
  closes the app at launch. `android.buildIds` in `crosstive-module.json`
  names it, so every build writes a new ID, as Google's Gradle plugin does for
  a build that shrinks (`InjectMappingFileIdTask`: a random UUID without
  dashes, never up to date). `crashlytics:mappingfile:upload` reads the ID
  from the first `<string>` with that name in the file it is given.
- **No public fatal record.** iOS `ExceptionModel.isFatal`/`onDemand` and
  `recordOnDemandExceptionModel` are private; Android 21.1.1 has no
  `recordFatalException`. `fatal: true` adds the key `fatal=true`: per event
  on Android (`recordException(Throwable, CustomKeysAndValues)`), for the rest
  of the run on iOS.
- **Frames.** `JavaScriptFrame.swift` and `JavaScriptFrame.kt` hold the same
  pure parser for Hermes, V8, and JavaScriptCore stacks; change both and
  compare their output on the same stacks. The column goes into the symbol,
  because a release bundle is one line and a source map needs it. Android
  frames use the class `JavaScript`; `consumer-rules.pro` keeps the name of
  `JavaScriptError`, which names the issue.
- **Unsent reports.** Both SDKs answer `checkForUnsentReports` only the first
  time in a run (iOS answers "none" after that), and neither resets its answer
  after `send` or `delete`, so on both platforms the module keeps the first
  answer for every later and concurrent call, and answers `false` once the app
  sent or deleted the reports.
- **Android dependency:** `firebase-crashlytics` 21.1.1 is built with Kotlin
  2.1.21 and uses `firebase-common` 23.0.0, as `firebase-messaging` 26.0.3
  does.
- **`crash` traps with `preconditionFailure`** on the main actor after
  Firebase started; `audit:parity` reads `fatalError(` as a stub. Android
  throws from a main-thread `Handler`, which Crashlytics's uncaught-exception
  handler reports.
- **Verify** on devices with a Firebase project; the conformance needs say
  what the host arranges. `crash` needs a host that expects the app to close.
