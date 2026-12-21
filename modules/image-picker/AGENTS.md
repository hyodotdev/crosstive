# ImagePicker Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to ImagePicker.

- **Copies, not references.** Both pickers grant access that ends with the
  process, so the module copies each file to the cache directory.
- **iOS crops in `UIImagePickerController`**, the only system editor, which
  crops a square. Android has no system editor that apps can rely on, so the
  module depends on `com.vanniktech:android-image-cropper`.
- **iOS settles when a picker goes without a delegate call.** Only UIKit keeps
  the picker, which owns its delegate, so a picker released unanswered (the
  app dismissed a controller under it) returns no assets; a presentation
  UIKit refuses is `busy`.
- **The web crops in its own dialog**, `web/crop.ts`, inside a shadow root so the
  app's styles do not reach it.
