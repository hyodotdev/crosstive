# ScreenCapture Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to ScreenCapture.

- **Android** sets `FLAG_SECURE` on each activity's window from its own
  `ActivityLifecycleCallbacks` (created, started, resumed) while a tag is
  prevented, and clears it only on windows it flagged. Screenshots use
  `Activity.registerScreenCaptureCallback` (API 34, per started activity,
  `DETECT_SCREEN_CAPTURE`, plus the activity on screen when the module is
  created, which started before its callbacks); recordings use
  `WindowManager.addScreenRecordingCallback` (API 35,
  `DETECT_SCREEN_RECORDING`), whose return value answers `isRecording()`. Both
  permissions are normal ones in `android/AndroidManifest.xml`.
- **iOS has no public block.** `prevent` shows a window with the launch
  storyboard over each scene at `.alert + 1` while the app is not active
  (`willResignActive` to `didBecomeActive`, which covers the app switcher
  snapshot) and while the scene is captured. The secure `UITextField` layer
  trick was rejected: it moves the app into a private layer tree that changed
  across iOS 15 to 26, and a wrong guess blanks the app or protects nothing
  with no way to detect which.
- **iOS capture state:** `UITraitSceneCaptureState` per window scene with
  `registerForTraitChanges` (17+); `UIScreen.isCaptured` with
  `capturedDidChangeNotification` before (deprecated for the trait).
  Screenshots: `UIApplication.UserDidTakeScreenshotMessage` on 26+, the
  notification before.
- **`capture`** finds a view by `nativeID`: React Native's `nativeId` property
  on iOS, `ReactFindViewUtil` on Android, the view on top first. iOS uses
  `drawHierarchy`, which has effects such as blur, and `CALayer.render` for a
  view larger than the screen, which `drawHierarchy` cuts off. Android records
  the view into a `RenderNode` and lets `HardwareRenderer` draw it (API 29 on,
  up to 4096 pixels a side), since a software canvas has no shadows and fails on
  hardware bitmaps; larger views and older versions use the software canvas.
- **One owner of the state per platform**, the main actor or main thread.
  `javaScriptStopped()` allows every tag.
- **Verify:** the conformance suite checks the tags and that `isRecording`
  answers; `screenshot` and `screen-recording` need the host. That
  screenshots are black on Android, and the cover shows in the iOS app
  switcher and in a recording, is checked by hand on a device.
