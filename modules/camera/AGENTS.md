# Camera Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Camera.

- **The members act on the view that started last.** A view's command returns
  nothing, and `takePhoto` and `record` return a file, so they are members of the
  module. A device runs one camera at a time.
- **Setup and adjustments are apart.** The side, the mode, and the sizes need a
  new session or binding, which stops the picture for a moment. The light, the
  zoom, the exposure, and the flash do not.
- **A recording keeps its camera.** A change that needs a new setup waits until
  it ends. A view that goes away ends it, and `record` returns what it has.
- **iOS** changes the session only on `CaptureSession`'s queue, because starting
  it blocks. The microphone joins the session for a recording with sound only,
  so the system shows its sign no earlier.
- **Upright:** iOS asks `RotationCoordinator` for the angle from 17, and the
  interface before. Android sets `targetRotation` from the device's
  orientation, since the app may be locked to portrait. A photo keeps its turn in
  the EXIF data, and `width` and `height` count it.
- **Android** uses CameraX, bound to the view's `LifecycleOwner`; `unbind` names
  this view's use cases only. The JPEG quality and a video's mirroring are set
  when it binds. CameraX plays no shutter sound, so the module does.
- **Zoom 1** is the normal lens on both, and less is the ultra wide one.
- **Web:** a photo is a frame of the picture, drawn on a canvas. `MediaRecorder`
  has no limits, so the module counts time and bytes four times a second.
- **Verify:** the iOS simulator has no camera. The Android emulator shows a
  virtual room. In Chrome, `--use-fake-device-for-media-stream` and
  `--use-fake-ui-for-media-stream` run the web view without a camera.
