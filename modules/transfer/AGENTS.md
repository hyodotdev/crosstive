# Transfer Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Transfer.

- **The three implementations answer alike**: the same checks before the
  request, the same bytes in a form, and one last progress event with `bytes`
  equal to `total`, unless the server answers an upload before it has
  everything. A form is written by hand on each, because `FormData`
  changes line ends and OkHttp adds headers to its parts.
- **A download goes to a temporary file** that replaces the destination with a
  rename. Android copies it next to the destination first when that is another
  volume.
- **With `resume` a download writes to a kept part** in the caches, named by a
  hash of the URL and the destination. Next to it is the version of the file:
  a strong `ETag`, or else `Last-Modified`. An answer without one is not kept.
  The request asks for no compression, and only a 206 whose `Content-Range`
  runs from the end of the part to the end of the file is added to it. Another
  206, a 412, or a 416 removes the part and sends the request once more.
- **Only one transfer at a time uses a kept part**; another is `busy`. `cancel`
  returns once nothing writes to it anymore, so the next one can go on.
- **`cancel` frees the ID at once**, before the request has ended. Once a
  download's file is being put in place it comes too late: the download
  succeeds. What ends later checks that the ID is still its own.
- **No progress comes after a result.** `download`, `upload`, and `cancel` await
  `delivered()` of the runtime's `Broadcast` on iOS and Android, once nothing
  more can be sent.
- **iOS counts ticks for `timeoutMs`**, not time, so a pause in the background
  is not a timeout. URLSession's own timeouts are off. The body of a form is
  written to a temporary file, since URLSession sends only a file with a length.
- **iOS asks for time in the background** once for all transfers
  (`performExpiringActivity`), because each request holds a thread, and again
  when the app returns after iOS took it back.
- **Android uses React Native's OkHttp**, which it ships already:
  `HttpURLConnection` has no `PATCH`. React Native gives only the client of
  `fetch` a cookie store, so the module makes a client the same way. The
  dispatcher is its own too, so transfers do not take the places of `fetch`.
- **The web uses `XMLHttpRequest`**, since `fetch` reports no upload progress.
  It reads and writes `file://` URIs through the FileSystem module: the
  runtime does not hand its files to a platform module.
- **Verify:** the conformance suite. Besides `online`, some cases need the
  host to act: `transfer-progress` (it downloads as `conformance-progress` a
  second after the start), `transfer-running` (a download that gets no answer
  runs as `conformance-running`), `transfer-cancel` (it cancels
  `conformance-cancel` after a second), and `transfer-resume` (it cancels
  `conformance-resume` at its first progress, once). By hand, with a server of
  your own: a connection that breaks, a file that changed, and a server that
  answers a `Range` with 200, 412, or 416.
