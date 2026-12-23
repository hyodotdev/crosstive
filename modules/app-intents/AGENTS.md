# AppIntents Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to AppIntents.

- **The intents are in the app, not here.** Xcode reads them from the app's own
  sources while it builds, and only as constants. `crates/crosstive-cli/src/app_intents.rs`
  writes `AppIntents.swift` from `appIntents` in `crosstive.json`. The two meet in
  `AppIntentBridge` of the runtime, which both fill while the app launches.
- **iOS may start the app for an intent, without a screen.** `IntentDesk` starts
  JavaScript then. `Broadcast(waits: true)` keeps the intent until it listens.
- **An intent ends after 30 seconds** without a word to the user, so `IntentDesk`
  ends it after 25 with one.
- **Choices are kept in `UserDefaults`**, because the system asks for them while
  the app is closed.
- **Verify:** in the Shortcuts app of the simulator, run each intent of the example
  app once while the app is open and once after `simctl terminate`.
