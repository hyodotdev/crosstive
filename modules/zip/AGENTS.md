# Zip Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Zip.

- **The `zip` crate does the format.** Only its Deflate and AES features are on:
  each other one adds a decompressor to every app.
- **A pack is written to `<to>.part` and renamed**, so a failed one leaves the
  file that was there. Packs take turns, since async members run in parallel.
- **Never write a name before `enclosed_name` has checked it**, and never write
  a link: both can lead outside the directory.
- **`maxBytes` is checked twice**: the sizes in a ZIP file can be wrong.
- **Verify:** `cargo test -p crosstive-zip`, then the conformance suite on a
  device.
