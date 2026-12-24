# Foldable Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Foldable.

- **iOS** reads the hinge with `UIHingeInteraction` and the fold's place with
  `reservedRegions(kind: .division)`, both from iOS 27.1 and only for views.
  `FoldView` is as large as the window and lies behind the app, so its
  coordinates are the window's. UIKit runs `layoutSubviews` again when a region
  read there changes.
- **The SDK check is `canImport(UIKit, _version: 9127.0.85)`**, the UIKit of
  the iOS 27.1 SDK: Xcode 27.0 and 27.1 have the same Swift version. With an
  older SDK the module builds and `state` is `None`.
- **Android** has two sources. `WindowInfoTracker` tells the fold only while the
  window is across it, and never says closed. The hinge sensor (Android 11)
  tells the angle always, and the posture comes from it when no fold is in the
  window.
- **The web** knows a fold only while the device is bent or its screen has a
  gap: the Device Posture API and the Viewport Segments API, in Chromium.
- **Verify:** the suite runs on any device; the cases that fold need `foldable`
  (a foldable emulator or an iPhone Duo simulator) and `foldable-bend`, where
  the host bends it during the case.
