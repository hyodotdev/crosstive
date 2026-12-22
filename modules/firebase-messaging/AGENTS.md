# FirebaseMessaging Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to FirebaseMessaging.

- **Registration by Firebase installation ID only.** Firebase deprecated
  registration tokens (Android 25.1.0, iOS 13). The module turns the new mode
  on itself: `firebase_messaging_installation_id_enabled` in
  `android/AndroidManifest.xml`, `FirebaseMessagingInstallationIdEnabled` in
  `crosstive-module.json` `ios.infoPlist`. No deprecated call remains.
- **`register` returns the ID Firebase reports, not one it reads itself.**
  Neither SDK's `register` returns the ID: Android hands it to
  `FirebaseMessagingService.onRegistered`, iOS to
  `messaging(_:didReceiveRegistration:)`. Android always calls the service
  after `register()`, possibly before the task completes, so the module
  listens before calling. iOS calls the delegate inside `register` when it has
  the ID cached, and only when the ID changed otherwise, so the module returns
  the last reported ID when no new one arrives. Without any report in 30
  seconds `register` rejects with `unavailable`.
- **Registration starts at `register` and ends at `unregister`.** Firebase's
  auto-init registers by itself at a start. The module turns it off by default
  (`firebase_messaging_auto_init_enabled` in `android/AndroidManifest.xml`,
  `FirebaseMessagingAutoInitEnabled` in `ios.infoPlist`), turns it on after a
  successful `register` (with the ID reported) so Firebase keeps the
  registration fresh, and off again in `unregister` before it unregisters, so
  a signed-out device stays unregistered across starts; a failed `unregister`
  puts back the value it had. Both SDKs keep the switch on disk. `subscribe`
  still registers, because a topic needs a registration.
- **Android registers over the new API only with Google Play services
  26.12 or later** (`GmsRegistrationClient`, version code 261200000); older
  devices register through Play services with the same flag. Both report the
  ID to `onRegistered`.
- **Topics.** Android's topic client calls `blockingRegister` before each
  change. iOS changes a topic of `registrations/<fid>` directly, so the module
  registers first once per process.
- **No Google config files and no Google Services Gradle plugin.** Android's
  `FirebaseInitProvider` builds the default app from the string resources
  `google_app_id`, `google_api_key`, and `project_id`, which `android.values`
  creates; the sender ID comes from the app ID. iOS reads four `Info.plist`
  keys and calls `FirebaseApp.configure(options:)` once, unless another module
  or the app configured Firebase already.
- **No method replacing.** App events reach modules through the runtime
  ([decision](../../knowledge/decisions/0027-app-events-reach-modules-through-the-runtime.md)):
  `FirebaseAppDelegateProxyEnabled` is `false`, `AppEvents` hands the device
  token to `Messaging.apnsToken`, and the module calls `appDidReceiveMessage`
  for each message.
- **iOS reports a message once.** A notification message with
  `content-available` reaches both `onNotification` and
  `onRemoteNotification`; the module keeps the last 16 message ids. Only
  payloads with `gcm.message_id` count.
- **A data message starts JavaScript.** The module starts with the app, so
  `AppEvents` has a subscriber when iOS hands over the message that started it;
  Firebase itself is configured only when a message or a call needs it. The
  first listener gets the messages from before it. JavaScript then has ten
  seconds: iOS waits for the answer to the message, and Android holds a wake
  lock, because Firebase hands over the next message only after
  `onMessageReceived` returns.
- **Android dependencies:** `firebase-messaging` 26.0.3 is built with Kotlin
  2.1.21, which React Native's Kotlin 2.2 reads. `play-services-base` is
  declared at the version `firebase-messaging` uses, because its POM puts it
  on the run-time classpath only.
- **Verify** on devices with a Firebase project; the conformance needs say
  what the host arranges.
