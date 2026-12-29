# Clipboard Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Clipboard.

- **`contents` and `onChanged` never read the clipboard.** iOS uses only
  `has…` and `types(forItemSet:)`, which Apple lists as free of the paste
  prompt; Android reads only `primaryClipDescription`, which shows no notice.
  Keep any new check on those APIs.
- **A refused paste is detected, not reported.** iOS returns `nil` when the
  user taps "Don't Allow" or denies pasting in Settings, so a read whose `has…`
  was true and whose value is `nil` becomes `permission-denied`. Android 10 and later
  return `null` to an app that is not in front, so a read with no current
  activity becomes `permission-denied`.
- **iOS runs every pasteboard call on one serial queue**, because a read
  blocks its thread until the user answers the prompt.
- **Android serves a copied picture from `ClipboardFileProvider`**, declared in
  `android/AndroidManifest.xml` with `grantUriPermissions`, which the
  clipboard needs to grant the pasting app the URI. It serves one file, in
  `noBackupFilesDir/crosstive-clipboard`, replaced by the next `setImage` and
  deleted by `clear`. A content provider of its own avoids a dependency and a
  resource file, which a module cannot ship.
- **Android gets `ClipboardManager` on the main thread.** Up to Android 8.1 it makes a
  `Handler` when it is first created, which fails on a thread without a `Looper`.
- **`sensitive` on iOS is `localOnly`.** iOS 27.3 adds a `concealed` argument
  to `setItemProviders`; use it for `sensitive` once the SDK the build uses
  declares it.
- **Some platforms cannot empty the clipboard.** The web writes empty text.
  Android below 9 writes empty plain text marked with the `CLEARED` extra, which
  `contents` reports as nothing: a clip with no MIME type is accepted there
  (AOSP `ClipboardService` checks only for items), but other apps read type 0.
  `text` returns `null` for empty text on every platform.
- **A picture the module decodes is at most 4096 pixels on its longest side**
  (`image()`, and the PNG form iOS and the web write), so a huge picture cannot
  exhaust memory. iOS decodes through ImageIO thumbnails, Android through
  `ImageDecoder.setTargetSize` (halving with `inSampleSize` below Android 9).
  The web keeps within iOS Safari's 4096 × 4096 canvas.
- **Verify:** `bun run generate:check`, then the module's conformance suite on
  a device. Failures only a broken system can cause (a PNG encoder that fails,
  a full disk) have no conformance case.
