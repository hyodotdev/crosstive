# Symbols Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Symbols.

- **Apple's platforms only.** Apple licenses SF Symbols for apps on its own
  systems, so the module ships no pictures of them for Android or the web.
- **A name the system does not know** draws nothing. `exists` is how an app
  asks, since each system version adds symbols.
- **Effects by version:** pulse and variable color need iOS 17, the others iOS 18. An older system draws the symbol without a movement.
- **Verify** by eye with the Symbols sample: colors, levels, and one movement of
  each kind.
