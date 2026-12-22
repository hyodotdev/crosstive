# ImagePicker Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to ImagePicker.

- **Copies, not references.** Both pickers grant access that ends with the
  process, so the module copies each file to the cache directory.
- **iOS crops in `UIImagePickerController`**, the only system editor, which
  crops a square. Android has no system editor that apps can rely on, so the
  module depends on `com.vanniktech:android-image-cropper`. The iOS editor returns
  a wide photo uncropped unless the user enlarges it, so the module cuts its middle.
- **iOS settles when a picker goes without a delegate call.** Only UIKit keeps
  the picker, which owns its delegate, so a picker released unanswered (the
  app dismissed a controller under it) returns no assets; a presentation
  UIKit refuses is `busy`.
- **`capture` uses the system's camera** on both platforms: the camera source of
  `UIImagePickerController`, which iOS has not deprecated, and the camera app on
  Android through `TakePicture` and `CaptureVideo`. The web and Apple TV have no
  such screen.
- **Android asks for `CAMERA` only when the app declares it.** The camera app
  needs no permission of ours, but Android refuses the intent of an app that
  declares the permission and does not have it. The module must never declare it.
- **`CaptureFileProvider` lets the camera app write one file**, which the module
  makes first and removes when the user closes the camera. The crop screen writes
  through it too: it throws, and ends the app, for a `file://` address.
- **An Android activity can go while a picker or the camera is open.** The app
  template restores no activity state, so `OpenScreen` hands the request in the
  activity's result registry to the next activity. When that one resumes without
  a result, `capture` goes by whether the camera wrote the file, and any other
  call fails.
- **The process can end too.** `OpenScreen` writes a note while a screen is open,
  and the next process reads it before its first activity starts, which is why the
  module sets `startsAtLaunch`. `pendingResultAndroid` finishes what the note says.
  The note holds a `Parcel`, so one from another build of Android is dropped.
- **Camera apps disagree on the front camera.** Android has no public extra for
  it, so `CapturePhoto` and `CaptureVideo` send the ones they are known to read.
- **Verify:** no script crops a photo: do it by hand on both systems after a change
  to `pickCropped`, with a wide photo. An interrupted call needs a person too: open the camera or a picker, run
  `adb shell am kill <package>`, and finish. `capture` needs someone at the camera, except on a device without
  one (`camera-missing`). The iOS simulator shows the photo camera, whose shutter
  does nothing, and has no video camera (`video-camera-missing`).
- **The web crops in its own dialog**, `web/crop.ts`, inside a shadow root so the
  app's styles do not reach it.
