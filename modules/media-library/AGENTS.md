# MediaLibrary Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to MediaLibrary.

- **No web.** The spec leaves the web out, so every member rejects with
  `unavailable` there; there is no `web/` implementation.
- **Thumbnails are files.** React Native's `Image` cannot read a `ph://` asset
  on iOS, so both platforms write a JPEG to the cache directory and return its
  `file://` URI. A thumbnail of the same photo and size is reused.
- **Android access is one permission for photos:** `READ_MEDIA_IMAGES` on Android 13
  and later, `READ_EXTERNAL_STORAGE` before. On Android 14 and later the user may
  share only some photos, which the module reports as `limited`; its manifest
  declares `READ_MEDIA_VISUAL_USER_SELECTED` for that.
- **The app declares `READ_MEDIA_VIDEO`, not the module.** What `requires` or the
  module's manifest names reaches every app that installs the module, also one that
  shows only photos. `requestPermission` asks for it when the app declares it, and
  `videos` names the missing line.
- **`Photo.created` is in seconds**, unlike the milliseconds of other modules. It is
  published, so it stays, and `LibraryVideo.created` follows it.
- **`save` looks at the content, then asks.** Both platforms find the type from the
  file's bytes, so a wrong extension does not matter and a wrong file never shows
  a prompt. AVFoundation goes by the extension, so a video whose name hides what
  it is gets a second name, a hard link, while it is added.
- **`save` asks iOS for add-only access**, which shows a smaller prompt than
  reading and does not grant it. Photos lets only an app with full read access fetch
  or create albums, so `album` asks for that.
- **`remove` looks at the library for the answer** on Android 11 and later, so it does
  not depend on the activity that would receive the result of the question.
- **Android 10 and later need no permission to add.** The module's manifest sets
  `maxSdkVersion="28"` on `WRITE_EXTERNAL_STORAGE`, and the manifest merger carries
  it to the line the CLI writes without it. Below Android 10 `save` copies into the
  shared folder and waits for the media scanner's id.
- **Only `remove` deletes from the library**, and a failed `save` the entry it made
  itself.
- **Verify:** `save` cases that add to a library need `photo-saving`, which a run
  gives only a simulator or an emulator. The rest are the device checks in
  [`apps/example`](../../apps/example/README.md). The cases that delete
  also need someone to answer the question: `photo-delete` or `photo-delete-declined`.
  The cases that read photos need `photos`: access granted and at least one photo in the library.
