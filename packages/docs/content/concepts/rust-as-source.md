---
title: Rust as the source
description: Why a module's contract is a Rust trait, and what is generated from it.
---

Every Crosstive module starts as a small Rust crate that holds declarations
only: one trait, the types it uses, and their doc comments.

```rust
/// Persistent key-value storage backed by a Rust engine.
#[crosstive::module(name = "Kv", kind = "rust")]
pub trait Kv {
    /// Returns the value stored under `key`, or nothing when the key is missing.
    fn get(&self, key: String) -> Result<Option<String>, KvError>;

    /// Rewrites the storage file without stale entries.
    async fn compact(&self) -> Result<CompactReport, KvError>;
}
```

`crosstive generate` reads the crate and writes everything else: the
TypeScript facade and declarations, the C++ that React Native loads, the Swift
protocol and Kotlin interface an implementation conforms to, the web glue that
describes each member to the browser runtime, the build files, and the API
reference on this site.

## Why one source

- **Nothing to keep in step.** A native module usually has a TypeScript type,
  a Swift signature, and a Kotlin signature that agree only because someone
  kept them agreeing. Here they are one file's output.
- **The compiler checks the contract.** The spec crate must pass
  `cargo check`, so a type that does not exist or a result with no error type
  fails before any binding is written.
- **Breaking changes are visible.** Each module commits a snapshot of its
  contract, `spec.ir.json`. A removed member or a changed type shows up as a
  diff, and an audit compares it with the last release.
- **The spec can be reviewed alone.** A spec has no implementation in it, so a
  module's API is approved before anyone writes the code behind it.

## Why Rust for the spec

A spec needs sum types, optionals, integer widths, results with typed errors,
async functions, and doc comments. Rust has all of them in its ordinary
syntax, and its compiler is the validator. A module implemented in Rust uses
the same trait as its contract, with no second definition.

You do not need to know Rust to use a module. An author of a module written in
Swift, Kotlin, and TypeScript edits one short trait; see
[Write a thin module](/guides/thin-module).

## How names and types map

Rust names are converted to each language's convention: `freed_bytes` is
`freedBytes` in TypeScript, and the error variant `NotReady` is the code
`'not-ready'`.

| Rust                                       | TypeScript                        |
| ------------------------------------------ | --------------------------------- |
| `bool`                                     | `boolean`                         |
| `i8` to `i32`, `u8` to `u32`, `f32`, `f64` | `number`                          |
| `i64`, `u64`                               | `bigint`                          |
| `String`                                   | `string`                          |
| `Vec<u8>`                                  | `ArrayBuffer`                     |
| `Option<T>`                                | `T \| null`                       |
| `Vec<T>`                                   | `T[]`                             |
| `HashMap<String, T>`                       | `Record<string, T>`               |
| `crosstive::Json`                          | `Json`, exported by `crosstive`   |
| record (`struct`)                          | `interface`                       |
| enum without data                          | union of kebab-case strings       |
| enum with data                             | union of objects tagged by `type` |
| error (`enum`)                             | class extending `CrosstiveError`  |

A `Vec<u8>` parameter is `ArrayBuffer | ArrayBufferView | string`: it also
takes a `Uint8Array`, any other typed array, or a `DataView`, of which only the
bytes it shows cross, and a string, which arrives in Rust, Swift, or Kotlin as
its UTF-8 bytes. Results and fields are always an `ArrayBuffer`.

**An argument an app can leave out.** The last parameters of a member may be
left out when each is an `Option<T>`, or a record named `options` whose
fields all are. So
`fn share(&self, content: Content, options: Options)` is called as
`share(content)` when nothing in `Options` is required.

`Json` is any JSON value: `null`, a boolean, a number, a string, an array, or
an object of them. A module uses it where the shape of a value is the app's,
such as the parameters of an analytics event. A property that holds
`undefined` is left out and `undefined` in an array becomes `null`, as
`JSON.stringify` does. A NaN, an infinity, a function, a symbol, a bigint, or a
value nested more than 128 levels deep throws a `TypeError`. Numbers are
64-bit floats, so an integer beyond 2^53 loses precision, and a `Date` is
passed as `date.toISOString()`.

| Rust member                        | In TypeScript                                           |
| ---------------------------------- | ------------------------------------------------------- |
| `fn`                               | A synchronous method                                    |
| `async fn`                         | A method that returns a `Promise`                       |
| `#[crosstive::event] fn changed()` | `onChanged(listener)`, which returns a `Subscription`   |
| `Result<T, E>`                     | Returns `T` or throws the error class generated for `E` |

A result `Vec<HashMap<String, Json>>` is a list of rows whose type the app
names, such as `Sqlite.query<Note>(…)`. Crosstive does not check the rows
against that type.

A native view declares events the same way, and each becomes a prop that takes
the handler: `fn scanned(&self) -> Barcode` is `onScanned`. An event of a view
may return nothing, and its handler then takes no argument.

A module targets `android`, `ios`, `tvos`, and `web`. A member that only some of them
have carries `#[crosstive::platforms(...)]`, and one that a single platform has
also carries a suffix: `idfv_ios` in Rust is `idfvIOS` in TypeScript,
`sdk_int_android` is `sdkIntAndroid`, and `_web` is `Web`.
