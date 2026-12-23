# ScreenOrientation Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to ScreenOrientation.

- **iOS needs the runtime and the template.** UIKit honours the intersection
  of the app's orientations (the app delegate's
  `application(_:supportedInterfaceOrientationsFor:)`, deprecated in iOS 27
  for `UIWindowSceneDelegate.supportedInterfaceOrientations(for:)`) and those
  of the shown view controller. A module can set neither, so the lock is
  `AppEvents.shared.interfaceOrientationLimit` in `CrosstiveRuntime`, and the
  template's `AppDelegate` and `SceneDelegate` return
  `AppEvents.shared.supportedInterfaceOrientations(for:)`. That function gives
  way to a presented controller that allows none of the limit, because an
  empty intersection stops the app.
- **iOS turns the screen** with `setNeedsUpdateOfSupportedInterfaceOrientations()`
  on the root and presented controllers and
  `requestGeometryUpdate(.iOS(interfaceOrientations:))` (iOS 16+), and waits
  for `effectiveGeometry` to show an allowed orientation (2 s at most). iOS 15
  uses `attemptRotationToDeviceOrientation()`. The private
  `UIDevice.setValue(_:forKey: "orientation")` is not used.
- **`supports` runs the checks `lock` makes before it changes anything**
  (`target(of:)` in Swift, `lockable()` in Kotlin, `target()` on the web), so
  the two cannot disagree. The web adds full screen, since a browser decides
  only when asked.
- **iOS `unsupported`** is decided before the limit changes: an iPad without
  `UIRequiresFullScreen`, or a lock that does not meet `Info.plist`'s
  orientations and the shown controller's (React Native's root controller has
  no upside down on an iPhone).
- **An iPad with windows** (Stage Manager, or iPadOS 26 and later) changes the
  scene's interface orientation for a lock but does not turn it on screen, and
  from the iOS 27 SDK `UIRequiresFullScreen` no longer opts out of resizing
  (Apple's TN3192). Read in the documentation, not tried on an iPad.
- **iOS reads** `effectiveGeometry.interfaceOrientation` (16+, KVO-observable)
  and `UIWindowScene.interfaceOrientation` on 15. `changed` observes
  `effectiveGeometry`; iOS 15 reads the scene after each `UIDevice`
  orientation notification. UIKit's landscape names are the opposite side of
  the spec's (device top), so they are swapped.
- **Android** sets `requestedOrientation` on each activity from its own
  `ActivityLifecycleCallbacks` (created and started) and keeps the value each
  had, the manifest's, to put back on `unlock` and reload. Locks with a choice
  use the `USER_*`/`FULL_USER` values so the user's auto-rotate setting holds.
  Android 8.0 throws `IllegalStateException` when a translucent or floating
  activity (a sign-in or review sheet) asks for a fixed orientation; the
  module catches it and leaves that activity as it is. `unsupported`:
  multi-window, or Android 16+ with a target of 36+ on a sw600dp screen unless
  the app is a game or (target 36 only) sets
  `PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY`.
- **Android reads** `Display.rotation` with the panel's upright shape from
  `Display.mode` and maps it as `DisplayRotation` does. `changed` uses a
  `DisplayListener`, which also sees a 180° turn. The listener runs before the
  app's configuration has the new rotation, and `Display.rotation` answers
  from the configuration, so the module reads it again for two seconds.
- **Web:** `screen.orientation` with calls queued in order; `all-but-down` has
  no lock type. The lock is dropped on leaving full screen.
- **Verify:** the conformance suite locks on a phone (iOS on an iPhone, whose
  app allows portrait only) and needs `rotation` for `changed`, which
  `run-android.sh` gives an emulator. That the
  screen turns at once on iOS 16+, waits on iOS 15, and that a `Modal` with
  its own orientations does not stop the app are checked by hand on a device.
