# Health Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Health.

- **iOS hides a refusal to read.** A refused read finds nothing, as if there were
  no data. `permission` therefore answers `Unknown` and never guesses.
- **Totals come from the system**, which counts what a phone and a watch both
  measured once. Never add samples up instead. Health Connect has no average for
  some kinds, so `Quantity` computes those.
- **iOS ends the app** for a sample that ends before it starts, and for a missing
  usage text, so the module checks the first and the build the second.
- **Health Connect's library needs Android 8**, and the module Android 7. The
  manifest overrides that, so nothing of the library may be touched before the
  version check in `status`.
- **Health Connect refuses an app without a privacy policy screen.**
  `PrivacyPolicyActivity` opens the link of the app's `health_privacy_policy`.
- **The app declares the permissions**, not the module: Google Play asks the
  developer to explain each one.
- **Verify** on the iOS simulator and on an Android 14 emulator, which both keep
  health data.
