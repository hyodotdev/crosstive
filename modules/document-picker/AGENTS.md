# DocumentPicker Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to DocumentPicker.

- **MIME types are checked before the browser opens**, with the same pattern
  on every platform (a type without parameters, one of the seven `kind/*`
  wildcards iOS has a file type for, or `*/*`), so
  `invalid-input` needs no person. `save` takes no wildcard.
- **Copies live until the next pick.** With `copy` (the default), each file is
  copied to `crosstive-document-picker/<uuid>/<name>` in the app's cache, and
  the next pick that returns files removes the previous ones. A cancelled pick
  keeps them.
- **`modifiedAt`** is the original's date on every platform: iOS reads
  `contentModificationDateKey` (a move keeps it), Android reads
  `COLUMN_LAST_MODIFIED` from the same query as the name and size, with 0 or
  missing as `null`, and the web reads `File.lastModified`. Android queries
  every column, since a plain content provider may not have that one.
- **iOS:** `UIDocumentPickerViewController(forOpeningContentTypes:asCopy:)`.
  A wildcard maps to a supertype (`image/*` to `.image`, `video/*` to
  `.movie`, and so on); a MIME type iOS does not know becomes a dynamic type
  that matches nothing, so it is `invalid-input`. Every file is
  `[.data, .package]`, which leaves folders out. Copies arrive in `tmp/` and
  are moved to Caches inside the delegate call. Without a copy the module
  holds the security-scoped access of the last pick until the next pick or a
  reload; it keeps no bookmarks, so access ends when the app quits. `save`
  exports a copy (`forExporting:asCopy: true`); a `name` is offered through a
  hard link or copy in its own folder, removed when the browser closes. Swipe
  down and Cancel both return `[]` or `false`. One browser at a time: a second
  call, a controller that refuses to present, or no foreground scene is
  `busy`. The picker owns its delegate and nothing else keeps it, so a picker
  UIKit lets go without a delegate call (the app dismissed a controller under
  it) answers as a cancel. The Swift target builds for iOS only.
- **Android:** `ACTION_OPEN_DOCUMENT` and `ACTION_CREATE_DOCUMENT` through the
  activity's result registry, so no activity subclass is needed. The registry
  entry is removed when the result comes or the activity is destroyed. A
  destroyed activity loses the choice: the call rejects with `failed`, and the
  mutex is free again.
  Copied names are cleaned of separators, control characters, and leading
  dots, and get an extension from the type when they have none. Without a copy
  the module takes a persistable read grant when the provider offers one;
  Android keeps at most 512 per app and drops the oldest
  (`MAX_PERSISTED_URI_GRANTS` in AOSP's `UriGrantsManagerService`). A `save`
  whose write fails deletes the new document and throws `failed`.
- **The web** uses `showOpenFilePicker` where the browser has it, else a
  hidden `<input type="file">` and its `cancel` event. Files come back as
  `blob:` URLs; the next pick that returns files revokes the previous ones.
  Without a recent tap or key press the call is `unavailable`. `save` is
  unavailable on the web, by the spec.
- **Verify:** the suite checks MIME validation without a person. Picking needs
  `document-picked` (a person chooses one PDF), and cancelling needs
  `document-cancelled` (a person closes the browser). The `save` cases also
  need `document-file`: `values.document` is the `file://` URI of a PDF the
  host wrote; `document-saved` means a person saves it.
