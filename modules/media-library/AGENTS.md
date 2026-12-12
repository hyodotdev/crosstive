# MediaLibrary Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to MediaLibrary.

- **No web.** The spec leaves the web out, so every member rejects with
  `unavailable` there; there is no `web/` implementation.
- **Thumbnails are files.** React Native's `Image` cannot read a `ph://` asset
  on iOS, so both platforms write a JPEG to the cache directory and return its
  `file://` URI. A thumbnail of the same photo and size is reused.
- **Android access is one permission:** `READ_MEDIA_IMAGES` on Android 13 and
  later, `READ_EXTERNAL_STORAGE` before. On Android 14 and later the user may
  share only some photos, which the module reports as `limited`; its manifest
  declares `READ_MEDIA_VISUAL_USER_SELECTED` for that.
- **Verify:** the device checks in
  [`apps/example`](../../apps/example/README.md). The cases that read photos
  need `photos`: access granted and at least one photo in the library.
