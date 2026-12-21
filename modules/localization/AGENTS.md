# Localization Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Localization.

- **iOS reads `Locale.Components`** from iOS 16, and the older
  `Locale.components(fromIdentifier:)` before it; both give the same codes.
- **Android reads the resources' configuration**, which follows a language set
  for this app alone on Android 13 and later.
