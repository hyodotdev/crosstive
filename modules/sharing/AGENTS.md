# Sharing Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Sharing.

- **Android copies files before sharing.** `SharingFileProvider` serves only
  `cache/crosstive-sharing/<share>/<index>/<name>`, read-only, so a target
  never reaches another app-private file through a crafted URI, and a target
  that reads late still finds the file. The next share removes the previous
  copies. The grant travels in `ClipData` with `FLAG_GRANT_READ_URI_PERMISSION`.
- **`mimeType` reaches apps through the file's name or URI.** iOS links a file
  whose extension gives no type to `cache/crosstive-sharing/<share>/<index>/<name>.<ext>`,
  with the extension `UTType(mimeType:)` prefers, since apps read the type from
  the name. Android puts it in the content URI's `type` query parameter, which
  `SharingFileProvider.getType` reads, and uses it as the intent's type. The
  web sets it as the `File`'s type when the fetched blob has none.
- **Android learns the target from a broadcast.** `Intent.createChooser` gets a
  mutable `PendingIntent` to `SharingChoiceReceiver`; the activity result only
  says the sheet closed. The report can arrive after the result, so `share`
  waits `LATE_CHOICE_MS` for it before it answers `completed: false`.
- **iOS settles when the sheet goes without its handler.** The handler owns
  the answer and only UIKit keeps the sheet, so a sheet released unanswered
  (the app dismissed a controller under it) returns `completed: false`.
- **iOS gives the title to the first item** through `UIActivityItemSource`: the
  subject of an email and `LPLinkMetadata` for the sheet's header.
- **The web cannot name the target** and reports `completed: true` whenever
  `navigator.share` resolves.
- **Verify:** the conformance suite checks validation without a person; the
  cases with `needs` require someone to close the sheet or choose a target. A
  refused presentation on iOS (`busy`) and an `IOException` while copying on
  Android (`failed`) need a broken device state and are not in the suite.
