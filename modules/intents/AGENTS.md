# Intents Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Intents.

- **Nothing asks first whether an app is there.** Since Android 11 the system
  hides other apps, so the question would say no for apps that open fine.
  Starting is allowed, and fails with `unavailable`.
- **`openApp`** starts an app that Android hides through
  `getLaunchIntentSenderForPackage`, from Android 13 on, since
  `getLaunchIntentForPackage` finds no hidden app. An implicit intent finds only
  activities with the category `DEFAULT`, which a launcher's entry rarely has.
- **Files** are copied to the cache, where `IntentsFileProvider` serves them.
  Android refuses `file://` URIs between apps.
- **Extras** have types in Android and none in JSON. `Extras.kt` holds the rule:
  what fits an `int` is one, since the system's own screens read `int`.
- **Verify:** settings screens and `ACTION_CREATE_DOCUMENT`, which returns a
  URI, run on the emulator. For `openApp`, open an app that the system hides, such
  as one made with Crosstive.
