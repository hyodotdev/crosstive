# Location Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Location.

- **Android uses the platform's `LocationManager`**, so the module does not
  depend on Google Play services. `current` asks the networks nearby for eight
  seconds and then the satellites, which take up to half a minute indoors.
- **Android lint:** `current` checks the permission itself, which lint does not
  follow.
- **`address` is limited to the native platforms**: a browser has no lookup, and
  the module calls no service of its own.
- **`watch` lives in `Tracker`** on both platforms, and Android's compass in
  `Compass`. Both measure from the top of the device, however the screen is turned.
- **`requestPermission({ precise: true })`** asks for the exact position on
  Android 12 and later; `isPrecise` tells what the user chose on both platforms.
