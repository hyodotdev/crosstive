# Localization Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Localization.

- **iOS reads `Locale.components`**, because `Locale.Language` needs iOS 16 and
  the module supports iOS 15.1.
- **Android reads the resources' configuration**, which follows a language set
  for this app alone on Android 13 and later.
