# Brightness Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Brightness.

- **The module never writes a system setting.** iOS sets the brightness of
  the foreground scene's `UIScreen` (not `UIScreen.main`, deprecated in
  iOS 26); Android sets `screenBrightness` of each activity's window, so it
  needs no `WRITE_SETTINGS`.
- **iOS gives the user's brightness back when the app resigns active**
  (`willResignActive`, as a `MainActorMessage` on iOS 26 and later and a
  notification before) and applies the set value again when it is active
  (`didBecomeActive`), reading the user's brightness anew each time. iOS would otherwise keep the app's brightness
  after the app leaves, until the device locks, and an app in the background
  cannot set it (Apple's QA1751). A call while the app is inactive, as under
  Control Center, applies when it is active again.
- **Android follows activities** from its own `ActivityLifecycleCallbacks`
  (started and resumed), because the override belongs to one window. It keeps
  the override each window had before and puts that back on `restore`, so an
  override the app set itself survives.
- **Reading:** iOS reads the screen. Android returns the window's override
  when there is one, and otherwise `Settings.System.SCREEN_BRIGHTNESS`, which
  Android documents as 1 to 255, mapped to 0…1; Android has no public API for
  the display's brightness as a fraction.
- **`changed`** runs only while a listener is subscribed. iOS observes
  `UIScreen.BrightnessDidChangeMessage` on iOS 26 and later and
  `UIScreen.brightnessDidChangeNotification` before, and also reports the
  module's own sets and put-backs. Android observes `SCREEN_BRIGHTNESS` with a
  `ContentObserver` and reports the module's own window changes itself, since
  an override leaves the setting as it is (also when a changed activity
  stops). Both read the brightness anew on each tick and drop a value equal to
  the last one sent.
- **One owner of the state per platform**: the main actor on iOS, the main
  thread on Android. `restore` never fails and `javaScriptStopped()` restores,
  so a reload leaves the user's brightness.
- **NaN** passes the runtime as a number; `setBrightness(NaN)` changes
  nothing. Other values are clamped to 0…1.
- **Verify:** the conformance suite reads back exact values on Android. On
  iOS the readback case needs a device with a backlight
  (`screen-brightness`); the simulator is not relied on to keep a set value.
  The `changed` case needs the host to change the brightness while it waits
  (`brightness-change`), such as with
  `adb shell settings put system screen_brightness 100`. That the screen
  really changes, and returns after the app switcher, Control Center, and a
  lock, is checked by hand on a device.
