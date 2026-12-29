# Document Scanner Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to DocumentScanner.

- **iOS asks for the camera first.** Without it `VNDocumentCameraViewController`
  opens and stays black.
- **iOS writes one page at a time.** A page takes tens of megabytes until it is a
  file. The PDF holds the same JPEGs, not pictures drawn again.
- **iOS looks whether the scanner is still there** while it waits: an app that dismisses
  the screen under it takes it away without a delegate call.
- **Android copies the files** out of the folder of Google Play services, which the
  next scan uses again.
- **Verify:** the simulator has no scanner, so the suite checks only `isAvailable` and the
  rejection there. The emulator's camera shows a drawn scene: press the shutter there,
  since nothing looks like a page.
