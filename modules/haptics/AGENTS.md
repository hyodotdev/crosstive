# Haptics Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Haptics.

- **Android patterns are vibrations** with a fixed length and strength per style,
  so they feel alike on devices whose motor has no amplitude control.
- **Verify:** the conformance cases only show that a call returns. Feel the
  patterns on a real device.
- **The web plays the same lengths** through `navigator.vibrate`, which Safari and
  desktop browsers ignore.
