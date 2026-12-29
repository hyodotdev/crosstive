# AppIntegrity Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to AppIntegrity.

- **The two platforms stay apart.** App Attest signs with a key that Apple
  confirms once; Play Integrity gives a token per request that Google decodes.
  A server treats them differently, so one member for both would hide that.
- **Hashes:** iOS members hash what they get with SHA-256, because Apple takes a
  hash only. `tokenAndroid` passes its text on, since Google returns it as it is.
- **An expired provider** is prepared again inside `tokenAndroid`, once.
- **Keys on Android** try StrongBox first. From Android 12 the device fetches
  the keys that sign the certificates, so creating one can need a network.
  Their aliases have a prefix, apart from the app's own.
- **`isAvailable` on Android** asks whether Google Play is installed and turned on.
  The manifest's `<queries>` lets the module see it.
- **Verify:** the iOS simulator has no App Attest. A real integrity token needs
  a Google Cloud project with the Play Integrity API. Attested keys run on the
  emulator, whose certificates do not lead to Google's root.
