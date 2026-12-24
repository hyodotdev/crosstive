# AgeRange Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to AgeRange.

- **`under` is the first age the user has not reached** on both platforms. Apple
  reports the next age gate, Google the last year of the range, so Android adds
  one.
- **`atLeast` is `0`** below the lowest age. Apple reports nothing there, Google
  reports `0`.
- **Not shared is `null`, not an error.** Apple throws `notAvailable` and
  `declinedOnboarding` when the user closes its question.
- **`ages`** set the ranges on iOS. Google Play takes them from the Play Console;
  the module still checks them, so a mistake shows on both platforms.
- **iOS 26.0 and 26.1** have the question but do not tell what a law asks for,
  so `requirements` is empty there.
- **Verify:** Google answers only for an app that came from Google Play
  (`play-unavailable` otherwise), or for a license tester. Apple's sandbox
  accounts have test ages in Settings, under Developer.
