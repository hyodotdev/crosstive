# FileSystem Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to FileSystem.

- **`std::fs` only.** The same code runs on the web through the runtime's
  WASI file table, which keeps files in memory.
- **The directories are `files/` inside the runtime's data and cache
  directories**, so they never collide with another module's files, such as
  Kv's log.
- **A URI is decoded by hand** in `rust/src/lib.rs`: the crate has no
  dependency besides the spec.
- **Verify:** `cargo test -p crosstive-file-system`, then the conformance suite
  on a device.
