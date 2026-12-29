# Kv Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Kv.

- **Storage format.** One append-only file, `<data dir>/kv/data.log`. The
  format and the recovery rules are documented at the top of
  `rust/src/store.rs`; change them there first. A format change must keep
  reading files that released versions wrote.
- **No dependencies.** The engine uses the standard library only, including
  its CRC-32. Keep it that way unless a dependency removes real risk.
- **Errors that the API cannot trigger.** `failed` and `unreadable` need a damaged
  or unwritable file, so `rust/tests/kv.rs` covers them and the conformance
  suite does not.
- **Tests write under `CARGO_TARGET_TMPDIR`**, one directory per test.
- **Verify:** `cargo test -p crosstive-kv`, then the device checks in
  [`apps/example`](../../apps/example/README.md).
