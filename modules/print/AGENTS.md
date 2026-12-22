# Print Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Print.

- **Android draws the PDF of `pdf` itself.** A `WebView` writes PDFs only through
  its `PrintDocumentAdapter`, whose callbacks have package-private constructors:
  only the system's print screen can create them. Declaring a class in
  `android.print` to reach them is not an option. So `HtmlPdf` shows the web view
  on a private virtual display, `PageScripts` finds where pages end, and
  `PdfWriter` writes a picture of each page at 216 dpi with its text invisible on
  top, which readers search and copy. `html` uses the system's adapter and prints
  real text.
- **`PageScripts` follows print rules:** `@media print`, `break-before`,
  `break-after`, `break-inside`, and lines, rows, and pictures that stay whole. It
  does not read `@page`.
- **The text layer is Helvetica with a `ToUnicode` map.** An empty Type 3 font is
  smaller, but Apple's PDFKit finds no text in it.
- **iOS loads HTML from a file** in the app's caches, since a web view shows
  `file://` pictures only on a page that comes from a file under the folder it
  may read.
- **The page count is read from the finished file** on both platforms.
- **A picture that ends early** is found by decoding a small copy. iOS does not
  tell for a PNG or HEIC, nor Android before 9, and they print what is there.
- **iOS settles after the options go without a job.** UIKit does not call the
  completion handler in every case, so `PrintScreen` waits a moment and answers
  `false`.
- **The web keeps its hidden frame until the next print**, since Safari on iOS
  reads it after `print()` returned.
- **Scripts of the HTML never run**, since it can hold text of other people and
  shows the app's files. The web uses the frame's sandbox, iOS
  `allowsContentJavaScript`, and Android a policy at the top of the HTML, as the
  module's own scripts need `javaScriptEnabled`. A frame has its own policy, so
  Android loads none. No platform goes on to another page.
- **Verify:** the suite checks `pdf` and every rejected file without a person. The
  cases with `needs` require someone to close the print screen or save the PDF.
