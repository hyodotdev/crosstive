# Crypto Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Crypto.

- **No hand-written cryptography.** Digests come from the `sha2` crate and
  random bytes from `getrandom`. A new primitive uses a reviewed crate too.
- **The random length limit** is `MAX_RANDOM_BYTES` in `rust/src/lib.rs`. The
  conformance suite and the README repeat its value; change all three
  together.
- **`random-unavailable` cannot be triggered** from a test, so no test or
  conformance case covers it.
- **Verify:** `cargo test -p crosstive-crypto`, then the device checks in
  [`apps/example`](../../apps/example/README.md).
