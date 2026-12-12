# crosstive-ir

Language-neutral intermediate representation of a Crosstive module spec, with its JSON snapshot format.

**Owner:** `crates/crosstive-ir`. **Status:** built, `IR_VERSION` 1. The JSON
shape is a proposal until it passes the
[Public Contract Design Gate](../../knowledge/internal/02-architecture.md#public-contract-design-gate).

- `Module` and the types under it describe one spec. `Module::to_json` writes
  the committed `spec.ir.json`.
- `PLATFORMS` is the platform registry: each platform's id, member-name
  suffixes, and the language a platform-kind module is written in there.
  Supporting a platform starts with a row here
  ([ADR 0007](../../knowledge/decisions/0007-module-c-abi-and-platform-plugins.md)).
