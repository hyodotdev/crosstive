# 0003: Own generator that reuses proven designs

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

Stage 1 needs a generator that turns a Rust module trait into TypeScript, a C++
JSI layer, and Swift and Kotlin bindings. Three existing tools cover part of
that. They were evaluated on 2026-12-07 from their source, docs, and generated
output; nothing was benchmarked in this repository except crosstive's own spike
([0002](0002-thin-module-call-path.md)).

|                                                 | uniffi-bindgen-react-native 0.31.0-8                                                                                  | Craby (`crabygen` 0.1.0-rc.8)                           | Nitro Modules 0.37.2 (C++ layer)                                  |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| Contract source                                 | Rust (`#[uniffi::export]`)                                                                                            | TypeScript                                              | TypeScript                                                        |
| Generates                                       | TS, C++; Swift/Kotlin only through upstream UniFFI                                                                    | Rust trait, `cxx` bridge, C++                           | C++, Swift, Kotlin                                                |
| Strings, records, data enums at the JS boundary | Serialized in TS into an `ArrayBuffer`, then a `RustBuffer`; one extra JSI call per string                            | Direct JSI values; no data enums                        | Direct JSI values                                                 |
| `Vec<u8>` / `ArrayBuffer`                       | Length-prefixed copy                                                                                                  | Copied in, zero-copy out                                | Zero-copy, owning and non-owning                                  |
| Async                                           | Rust future polled from TS on the JS thread; an off-thread player is unreleased                                       | Sync Rust function on a C++ thread pool, not a `Future` | Thread pool, settles through `CallInvoker`                        |
| Thin module (Swift/Kotlin implementation)       | Only as a UniFFI foreign trait: Rust is compiled and in the call path                                                 | Unsupported by design                                   | Native fit, no Rust                                               |
| Maintenance                                     | One main author, pre-1.0, six of seven releases in 12 months were breaking, pins `uniffi =0.31` while 0.33 is current | One author, release candidates, none since August 2026  | Very active, one main author, a 1.0 spec syntax change is landing |

Two facts differ from what the names suggest: the npm package `craby` is an
unrelated 2015 package (Craby ships as `crabygen` and `craby-modules`), and
Craby's contract source is TypeScript, not Rust.

## Decision

crosstive writes its own generator (`crates/crosstive-codegen`) and does not
depend on any of the three at build time or run time. It reuses their designs:

- **Thick path:** a C++ TurboModule that converts JSI values directly and calls
  Rust over `extern "C"`, with `catch_unwind` → status → `jsi::JSError`. This is
  Craby's shape, and what the spike implements.
- **Bytes:** Nitro's owning / non-owning `ArrayBuffer` model, so a `Vec<u8>`
  returns to JS without a copy and an argument is borrowed for the call.
- **Async:** UniFFI's `RustFuture` protocol (poll, continuation, complete,
  free, cancel), polled off the JS thread and settled with
  `CallInvoker::invokeAsync`. Whether `uniffi_core`'s implementation can be used
  without its `RustBuffer` scaffolding is unverified; Stage 1 decides between
  depending on it and reimplementing the protocol.
- **Callbacks from other threads:** ubrn's rule that a native thread blocks on
  the JS thread only when the callback returns a value or can fail.
- **Thin path:** Nitro's generated Swift wrapper and cached-method-ID JNI
  class, produced from the Rust trait instead of TypeScript.

## Evidence

- No tool has Rust as the source for all four outputs. ubrn is closest and
  leaves Swift and Kotlin to UniFFI's own bindings, which are shaped for direct
  Rust use, not for implementing a module in the platform language.
- ubrn's boundary serializes every non-primitive value. The brief requires
  direct JSI values with no serialization step.
- Only Nitro's design supports a thin module without Rust in the build, and
  [0002](0002-thin-module-call-path.md) measures why that matters.
- Each tool depends on one main author, and two are pre-1.0 with breaking
  generated-code changes. A framework whose public contract is its generated
  code cannot take that as a build dependency.

Sources: `jhugman/uniffi-bindgen-react-native` (commit `2651182`),
`leegeunhyeok/craby` (commit `49ac137`), `margelo/nitro` (tag `v0.37.2`), the
UniFFI manual (lifting and lowering, async overview, foreign traits), and the
npm and crates.io registries.

## Consequences

- crosstive owns the full generator and its tests, including threading and
  lifetime rules the other tools have already debugged. Golden tests and the
  conformance suite carry that risk.
- Generated C++ can stay one readable function per member, which the spike
  shows is enough for direct JSI conversion.
- A UniFFI-compatible mode is not planned. A crate that already uses UniFFI is
  wrapped by a crosstive trait instead.

## Alternatives

- **Adopt ubrn wholesale.** Fails the no-serialization and thin-module
  requirements and adds a pre-1.0 dependency that lags UniFFI.
- **Fully independent design.** Would discard threading and interop patterns
  that the three projects have already proven.
