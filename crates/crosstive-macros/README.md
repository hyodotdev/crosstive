# crosstive-macros

Procedural macros that mark a Rust trait or type as part of a Crosstive module spec.

**Owner:** `crates/crosstive-macros`. **Status:** built. The attribute names
are a proposal until they pass the
[Public Contract Design Gate](../../knowledge/internal/02-architecture.md#public-contract-design-gate).

The macros only make a spec crate compile: they strip the marker attributes,
add common derives, and give an event the signature an implementation
provides. The generator reads the same source with its own parser and reports
spec mistakes. Use them through the `crosstive` crate.
