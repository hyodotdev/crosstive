# Pdf Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Pdf.

- **Android's `PdfRenderer` opens one page at a time**, and closing it while a page is
  drawn crashes. Every call goes through `PdfFile`, which lets one in at a time.
- **Text, links, and passwords on Android** come with Android 15 or a system update of
  Android 12 and later (`PdfRendererPreV`). `text` throws `unavailable` elsewhere, links
  do nothing, and a locked file fails with `unavailable`.
- **Android's view draws the pages itself**: each page at the width of the view, and
  the part on screen again in full detail once a zoom rests.
- **The web engine** is packed by `web/engine/build.sh` into `web/pdfjs*.txt`, which
  Metro serves as assets. Change the version and its integrity there. The character
  maps, fonts, and picture decoders load only for a file that needs them.
- **Verify:** run the suite, then open the sample and scroll, zoom, follow both links, and
  turn the device.
