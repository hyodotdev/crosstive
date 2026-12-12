# 0001: Rust source is the module contract

## Status

Accepted. Fixed by the project brief on 2026-12-07; not open for revision.

## Context

A crosstive module has one public contract and four consumers of it:
TypeScript, C++ (JSI), Swift, and Kotlin. Existing React Native toolchains
author that contract in TypeScript (Codegen, Nitro Modules, Expo Modules,
Craby) and generate or hand-write the native side from it.

crosstive puts module logic in Rust when the logic is thick. A TypeScript
contract would make Rust a generation target next to Swift and Kotlin, and its
type system (integer widths, `Option`, enums with data, `Result`) would have to
be reconstructed from annotations on TypeScript types.

## Decision

A module's contract is a Rust trait plus the Rust types it uses, marked with
`crosstive` attributes. TypeScript, C++, Swift, and Kotlin are generated from
it and never edited by hand. `///` doc comments on the Rust items are the
source of TSDoc, Swift documentation, KDoc, and the API reference.

No GraphQL, IDL, or TypeScript file is a source of the contract.

## Consequences

- Thick modules implement the trait they are specified by; the compiler checks
  the implementation against the contract.
- Thin modules still write a short Rust file. `crosstive module new --kind
platform` scaffolds it, and the generator reads it with `syn`, so building a
  thin module needs no Rust toolchain. See [0002](0002-thin-module-call-path.md).
- Only types with a defined mapping in all four languages are allowed. The
  generator stops with a source location on any other type.
- Contributors who know only Swift or Kotlin read a Rust trait to learn a
  module's API. Generated protocol and interface files show the same contract
  in their language.

## Alternatives

- **TypeScript as the source** (Nitro, Expo Modules, Craby): rejected by the
  brief. It keeps JavaScript developers in a familiar file but models Rust
  types indirectly.
- **A neutral IDL** (UniFFI UDL, GraphQL as in openiap): one more language for
  every author, and thick modules would state their contract twice.
