# BarcodeScanner Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to BarcodeScanner.

- **iOS** scans with `AVCaptureMetadataOutput` and reads pictures with Vision:
  `DetectBarcodesRequest` from iOS 18, `VNDetectBarcodesRequest` before it.
  In the simulator of iOS 26 only revisions 1 and 2 on the CPU find a code, so
  `read` uses revision 2 there. That revision, also the one of iOS 15, reports
  one code with bars many times, and `Picture` joins them.
  Every change of the `AVCaptureSession` runs on `Camera`'s queue, because
  starting it blocks; the view and the preview layer stay on the main thread.
  The preview layer maps a code's place to the view.
- **Android** uses CameraX and ML Kit's bundled model
  (`com.google.mlkit:barcode-scanning`, not `play-services-mlkit-…`), which
  works without Google Play services and adds a few megabytes to the app.
  CameraX is bound to the view's `LifecycleOwner`, and `unbind` names this
  view's use cases only.
- **Places on Android** go from ML Kit's upright picture to the buffer, to the
  sensor (`sensorToBufferTransformMatrix`, inverted), to the view
  (`PreviewView.sensorToViewTransform`), which also mirrors the front camera.
- **When the interface turns:** `PreviewView` turns the picture with the display,
  but only while `Preview` has no `targetRotation`. The places need nothing:
  they are turned back by the rotation each frame carries, and ML Kit reads a
  code in any direction. iOS has `RotationCoordinator` from 17. Before it the
  view turns with the scene's `effectiveGeometry` on 16 and with `UIDevice`'s
  notification on 15, since a half turn lays nothing out.
- **UPC-A** is an EAN-13 with a leading `0`. Apple reports it so. ML Kit and
  `BarcodeDetector` have a format for it, so asking for `ean13` asks for both,
  and the `0` is added.
- **Once per stay:** `Sightings` on each platform, keyed by format and text,
  with a second of absence. It outlives a pause shorter than that.
- **A failure** is reported once until the camera runs or the view stops. The
  view tries again when the app becomes active, which is also what happens
  after the user answers the question for the camera.
- **In use:** iOS sends an interruption and resumes the session itself; CameraX
  retries by itself. `started` is reported again when the picture is back. The
  light and the zoom are lost with the session and are set again.
- **Zoom 1** is the normal lens. An iPhone camera with an ultra wide lens
  starts at that lens, so 1 is its first switch-over factor.
- **Pictures** are read at 4096 pixels on the longest side at most, on iOS and
  Android, and places are scaled back to the file's pixels.
- **Web:** Chrome's detector ignores a photo's EXIF turn, so `read` draws the
  picture on a canvas first.
- **Verify:** simulators have no camera. The Android emulator shows a picture
  in its virtual scene. In Chrome, `--use-fake-device-for-media-stream` with
  `--use-file-for-fake-video-capture=<file>.y4m` runs the web view without a
  camera.
