# FileSystem Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to FileSystem.

- **`std::fs` only.** The same code runs on the web through the runtime's
  WASI file table, which keeps files in memory.
- **The directories are `files/` inside the runtime's data and cache
  directories**, so they never collide with another module's files, such as
  Kv's log.
- **`crosstive::files` reads and writes the URIs**, as in Zip.
- **Verify:** `cargo test -p crosstive-file-system`, then the conformance suite
  on a device.
