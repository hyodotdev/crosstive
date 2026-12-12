# crosstive

Public crate for Crosstive module authors: re-exports the macros and the runtime types a module spec uses.

**Owner:** `crates/crosstive`. **Status:** built. Its public surface is a
proposal until it passes the
[Public Contract Design Gate](../../knowledge/internal/02-architecture.md#public-contract-design-gate).

| Item                                                    | For                                                                                      |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `module`, `record`, `enumeration`, `error` (attributes) | A spec crate                                                                             |
| `Create`, `Context`                                     | A Rust implementation: how the module is constructed, and its data and cache directories |
| `Emitter<T>`, `Subscription`                            | A Rust implementation of an event                                                        |
| `glue!()`                                               | A Rust implementation crate: includes the generated C ABI                                |

How to write a spec is in
[`specs/module-spec/CONVENTION.md`](../../specs/module-spec/CONVENTION.md).
