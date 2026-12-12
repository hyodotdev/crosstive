# 0006: A module's spec is separate from its implementation

## Status

Accepted. Hyo required the split on 2026-12-07. The two names marked "working
name" below are fixed at the
[Public Contract Design Gate](../internal/02-architecture.md#public-contract-design-gate).

## Context

[ADR 0001](0001-spec-source-is-rust.md) makes Rust source the module contract.
The Stage 0 draft kept a thick module's spec and its Rust implementation in one
directory, `modules/<name>/rust/`. That has two costs:

- A spec cannot be reviewed alone. The reviewer reads a trait next to engine
  code, and a diff does not show whether the contract changed.
- A spec cannot be approved before work starts. Implementation effort is spent
  before the contract is agreed, and a contract change discovered in review
  discards that effort.

Hyo wants to validate a spec first and start the implementation only after it
is approved.

## Decision

### Two places

```text
modules/<name>/
├── spec/       # Contract: declarations only (every module)
├── rust/       # Rust implementation (thick module only)
├── ios/        # Swift implementation (thin module)
└── android/    # Kotlin implementation (thin module)
```

- `spec/` is its own Rust crate, `crosstive-<name>-spec` (working name). It
  holds the `#[crosstive::module]` trait and the records, enums, and errors
  the trait uses, and nothing else.
- A thick module's `rust/` crate depends on its `spec/` crate and implements
  the trait. A thin module has no `rust/` directory.
- The generator reads `spec/` only. Nothing under `rust/`, `ios/`, or
  `android/` can change generated output.

### A spec holds declarations only

The generator rejects a spec crate that contains a function body, an `impl`
block, a lifetime or generic parameter, a `macro_rules!` definition, or a
dependency other than `crosstive`. A spec therefore reads as a list of types
and signatures.

### Spec first, then implementation

A spec is validated without any implementation:

1. `bun run generate` parses `spec/`, applies the rules above and the
   [spec convention](../../specs/module-spec/CONVENTION.md), and writes the IR
   snapshot and every generated file.
2. `cargo check` compiles the spec crate, so a type that does not resolve
   fails before review.
3. `bun run audit:spec-semver` classifies the change against the last stable
   release.
4. Hyo reviews `spec/` and the generated `.d.ts`, which is the same contract
   as app developers see it.

How the approved spec reaches `main` depends on the module:

- **New module.** The spec merges by itself. `crosstive-module.json` carries
  `"status": "spec"` (working name): `audit:parity` reports the module as
  spec-only instead of failing, and the release workflow refuses to publish
  it. The implementation PR ends by setting `"status": "implemented"`, which
  `audit:parity` accepts only when every layer exists.
- **Change to an implemented module.** The spec change is the first commit of
  a draft PR and is approved there. The implementation follows in the same
  PR, because a published module must not export a member with nothing behind
  it.

After approval, an implementation commit that alters `spec/` or `spec.ir.json`
is a new spec change and returns to review.

## Evidence

None from the spike: it had no generator. The claim that a spec crate compiles
and generates alone is `BLOCKED (unverified)` until Stage 1 builds the first
module.

## Consequences

- A spec PR is small: `spec/`, the IR snapshot, and generated files.
- A thick module has two crates. The implementation imports the trait instead
  of declaring it.
- A thin module author writes Rust declarations but needs no Rust toolchain
  locally; CI runs `cargo check` on the spec crate.
- The Cargo workspace gains `modules/*/spec` and `modules/*/rust` members.
- `"status"` is one hand-set field. `audit:parity` fails when it says
  `implemented` and a layer is missing, and when it says `spec` and every
  layer exists.

## Alternatives

- **One crate, spec in `rust/src/spec.rs`.** Fewer crates, but nothing stops
  implementation code from sharing the file's scope, and a path filter cannot
  tell a spec change from an implementation change.
- **GraphQL as the spec language.** A GraphQL schema is separate from
  implementation by construction and reads easily. It cannot express integer
  and float widths, bytes, sync versus async, or a typed error per member
  without conventions on top, and a thick module would declare its contract
  twice. Rejected in favor of a declarations-only Rust crate; see ADR 0001.
- **No status field; treat a module with no implementation directory as
  spec-only.** Removes the hand-set field, but a half-finished implementation
  would look implemented, and where generated glue lives is not decided yet.
