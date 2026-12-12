# Module spec

The convention a Crosstive module spec follows, the semver baseline, and the
generator's golden fixtures. The spec source is Rust; the tools that read it
are `crates/crosstive-ir` and `crates/crosstive-codegen`.

- [`CONVENTION.md`](CONVENTION.md): how to write a spec and how generation
  works. Implemented, pending the Design Gate.
- `compatibility.json`: the oldest stable release `audit:spec-semver` compares
  against.
- `fixtures/`: two complete modules, `echo` (rust kind) and `host` (platform
  kind), whose committed generated files are the generator's golden output.
  `apps/example` runs both on device.

Nothing here is a hosted runtime.
