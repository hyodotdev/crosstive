# FirebaseRemoteConfig Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to FirebaseRemoteConfig.

- **Firebase starts as in the other Firebase modules**: from `Info.plist` on iOS, unless
  another one did, and by Google's provider on Android. The module starts at launch, so
  that a getter works in the first line of JavaScript.
- **No defaults in the module.** A getter gives `null` for a value of Firebase's source
  `static`, and `??` in the app is the default, next to where it is used and with a type.
- **Both platforms read numbers and booleans from the text by the same rules**, since the
  SDKs differ: iOS gives `0` and `false` for text that is neither.
- **`fetch` passes the age on each call.** The SDK's settings stay as they are.
- **Verify** needs a Firebase project with a published parameter. `rate-limited` comes after
  about five calls of `fetch(0)` within an hour.
