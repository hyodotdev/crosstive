# Module Spec Convention

> **Status: implemented.** The generator accepts exactly what this file
> describes. Hyo approved the attribute names, the supported type list, and
> the generated API shape on 2026-12-08; a change goes through the
> [Public Contract Design Gate](../../knowledge/internal/02-architecture.md#public-contract-design-gate).

A module's public contract is one Rust crate, `modules/<name>/spec/`.
TypeScript, Swift, Kotlin, and C++ are generated from it and are never edited
by hand. The implementation lives outside the spec crate and starts after the
spec is approved
([ADR 0006](../../knowledge/decisions/0006-spec-and-implementation-split.md)).

## Writing A Spec

A module is a trait marked with `#[crosstive::module]`. Its `kind` says where
the implementation lives:

- `kind = "rust"`: the module is implemented once in Rust, in
  `modules/<name>/rust/`, and runs on every platform.
- `kind = "platform"`: Swift and Kotlin implement the trait, and TypeScript in
  `modules/<name>/web/index.ts` on the web; the module builds without
  compiling Rust.

```rust
/// Key-value storage backed by a Rust engine.
#[crosstive::module(name = "Kv", kind = "rust")]
pub trait Kv {
    /// Returns the stored value, or `None` when the key is missing.
    fn get(&self, key: String) -> Result<Option<String>, KvError>;
    fn set(&self, key: String, value: String) -> Result<(), KvError>;
    async fn compact(&self) -> Result<CompactReport, KvError>;
}

#[crosstive::record]
pub struct CompactReport { pub freed_bytes: u64 }

#[crosstive::error]
pub enum KvError { Unreadable, Failed { message: String } }
```

### A Spec Holds Declarations Only

A spec crate contains the module trait, records, enums, errors, and their
`///` comments. The generator stops with an error when it finds any of these:

- a function body, including a default method body in the trait
- an `impl` block
- a lifetime or generic parameter
- a `macro_rules!` definition
- a dependency other than `crosstive`

The spec crate must also pass `cargo check`, so every type it names resolves.

### Attributes

| Attribute                                   | On           | Meaning                                                                        |
| ------------------------------------------- | ------------ | ------------------------------------------------------------------------------ |
| `#[crosstive::module(name, kind)]`          | trait        | The module. `name` is PascalCase and equals the trait name                     |
| `#[crosstive::module(..., platforms(ios))]` | trait        | Limits the module to the listed platforms; the default is every platform       |
| `#[crosstive::record]`                      | struct       | A value with named fields                                                      |
| `#[crosstive::enumeration]`                 | enum         | An enum; variants may carry named fields                                       |
| `#[crosstive::error]`                       | enum         | The error type of fallible members                                             |
| `#[crosstive::event]`                       | trait method | An event; the return type is its payload                                       |
| `#[crosstive::platforms(ios)]`              | trait method | A member only the listed platforms implement                                   |
| `#[crosstive::requires(ios = "...")]`       | trait method | A permission or manifest key the member needs, recorded in the IR per platform |
| `#[crosstive::view(name, props)]`           | trait        | A view the module draws; see [Views](#views)                                   |

Platform ids come from the registry in `crosstive_ir::PLATFORMS`: `android`,
`ios`, `tvos`, and `web` today. iOS and tvOS share one Swift implementation in
`ios/`; a member only one of them has is wrapped in `#if os(iOS)` or
`#if os(tvOS)` in the generated Swift.

### Type Mapping

| Rust spec            | TypeScript                               | Swift                         | Kotlin                         |
| -------------------- | ---------------------------------------- | ----------------------------- | ------------------------------ |
| `bool`               | `boolean`                                | `Bool`                        | `Boolean`                      |
| `i8` `i16` `i32`     | `number`                                 | `Int8` `Int16` `Int32`        | `Byte` `Short` `Int`           |
| `u8` `u16` `u32`     | `number`                                 | `UInt8` `UInt16` `UInt32`     | `UByte` `UShort` `UInt`        |
| `i64`, `u64`         | `bigint`                                 | `Int64`, `UInt64`             | `Long`, `ULong`                |
| `f32`, `f64`         | `number`                                 | `Float`, `Double`             | `Float`, `Double`              |
| `String`             | `string`                                 | `String`                      | `String`                       |
| `Vec<u8>`            | `ArrayBuffer`                            | `Data`                        | `ByteArray`                    |
| `Option<T>`          | `T \| null`                              | `T?`                          | `T?`                           |
| `Vec<T>`             | `T[]`                                    | `[T]`                         | `List<T>`                      |
| `HashMap<String, T>` | `Record<string, T>`                      | `[String: T]`                 | `Map<String, T>`               |
| `crosstive::Json`    | `Json`, exported by `crosstive`          | `Json`, a runtime `enum`      | `Json`, a runtime sealed type  |
| record               | `interface`                              | `struct`                      | `data class`                   |
| enum without data    | union of kebab-case strings: `'not-set'` | `enum`, camelCase cases       | `enum class`, `SCREAMING_CASE` |
| enum with data       | union of objects tagged by `type`        | `enum` with associated values | `sealed interface`             |
| error                | class extending `CrosstiveError`         | `enum: Error`                 | `sealed class : Exception()`   |

A `Vec<u8>` parameter is `ArrayBuffer | ArrayBufferView | string` in
TypeScript. Of a typed array or a `DataView` only the bytes it shows cross, and
a string crosses as its UTF-8 bytes, so the implementation always receives
bytes. A `Vec<u8>` result or field is always an `ArrayBuffer`.

Write names in doc comments as the spec spells them, in backticks: `from_ms`,
`changed`, `NotAsked`, `None`. TypeScript, the error messages, and the API
reference show them as JavaScript spells them: `fromMs`, `onChanged`,
`"not-asked"`, `null`.

**JavaScript may leave out the optional arguments at the end of a call**: an
`Option`, and a record parameter named `options` whose fields are all
`Option`s. The implementation gets no value, or the record with no field set.
Any other record is what the call is about, such as `contact` or `mail`, and
stays required even when each of its fields is optional. Put the optional
arguments last, and never make a caller pass an empty object or list: a list
that may be empty is an `Option<Vec<T>>`.

**JavaScript may leave out an `Option` field of a record it only passes in**: its
type is `field?: T | null`. A record that a member also returns keeps
`field: T | null`, so give the argument a record of its own when that would make
callers write `null`.

A JavaScript `number` outside the range of its Rust integer type, a missing
record field, or a value of the wrong type throws a `TypeError` before the
call reaches the implementation.

### JSON Values

`crosstive::Json` is for a value whose shape the spec cannot fix, such as the
parameters of an analytics event or a database row: `null`, a boolean, a
number, a string, an array, or an object of them. It goes wherever another
type does, and a spec that has a shape still declares a record.

| Language   | The type                                                                 | To and from plain values                                     |
| ---------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| TypeScript | `null \| boolean \| number \| string \| Json[] \| {[key: string]: Json}` | It is a plain value                                          |
| Swift      | `.null`, `.bool`, `.number(Double)`, `.string`, `.array`, `.object`      | `Json(jsonObject:)` and `jsonObject`, for `[String: Any]`    |
| Kotlin     | `Json.Null`, `.Bool`, `.Number(Double)`, `.String`, `.Array`, `.Object`  | `Json.from(Any?)` and `toAny()`, for `Map<String, Any?>`     |
| Rust       | `Json::Null`, `Bool`, `Number(f64)`, `String`, `Array`, `Object`         | `From` for `bool`, `f64`, `&str`, `String`, `Vec`, `HashMap` |

- **A result `Vec<HashMap<String, Json>>` is a list of rows**, whose type the
  caller may name: `Sqlite.query<Note>(…)` returns `Note[]`. Nothing checks
  the rows against it. Without a name a row is `Record<string, Json>`.
- **Numbers are 64-bit floats.** An integer beyond 2^53 loses precision; a
  spec that needs one declares `i64` or `u64`.
- **`undefined` goes as in `JSON.stringify`.** A property that holds it is
  left out, and in an array it becomes `null`. `toJSON` is not called: a
  `Date` crosses as `{}`, so the app passes `date.toISOString()`.
- **What is not JSON is a `TypeError`**: a NaN or an infinity, a function, a
  symbol, a bigint, or an `ArrayBuffer` anywhere in the value, and a value
  nested more than 128 arrays and objects deep, which a cycle always is.
- **A NaN or an infinity from Swift, Kotlin, or Rust arrives as `null`.** A
  web implementation that returns one fails with `internal`, as for any
  result that does not fit the spec.
- **An object does not keep the order of its keys**, and a key is any string,
  `__proto__` included.
- **`Option<Json>` takes `null` as no value**, so the implementation never
  sees `Some` of a JSON `null` from JavaScript.

### Members

| Rust                         | TypeScript                               | Swift                    | Kotlin                |
| ---------------------------- | ---------------------------------------- | ------------------------ | --------------------- |
| `fn`                         | Synchronous call on the JS thread        | `func`                   | `fun`                 |
| `async fn`                   | Returns a `Promise`                      | `func ... async`         | `suspend fun`         |
| `#[crosstive::event] fn x()` | `onX(listener)` returns a `Subscription` | returns `AsyncStream<T>` | returns `Flow<T>`     |
| `Result<T, E>`               | Throws the generated error class         | `throws(E)`              | `@Throws`, throws `E` |

In a Rust implementation an event is
`fn x(&self, emitter: Emitter<T>) -> Subscription`: the runtime calls it when
the first listener subscribes and drops the subscription when the last one
leaves.

The one instance of a Swift or Kotlin implementation outlives a reload of the
JavaScript. The generated protocol and interface have `javaScriptStopped()`,
which does nothing by default: the runtime calls it once each time the
JavaScript that used the module is gone. An implementation that keeps something
running, such as a recording, stops it there.

### Errors

An error variant becomes a kebab-case code: `NotReady` is `'not-ready'`. The
thrown object is an instance of the generated class, with `module`, `code`,
and the variant's fields as properties.

The framework throws the base class `CrosstiveError` with two codes of its
own:

- `unavailable`: the current platform does not implement the async member.
- `internal`: a Rust panic, or a Swift or Kotlin exception the spec does not
  describe. The module keeps working.

### Documentation

`///` comments are the documentation source. They become TSDoc, Swift doc
comments, KDoc, and the module's API reference page.

### Platform-Specific Members

- iOS-only members end in `_ios` in Rust and `IOS` in TypeScript, and carry
  `#[crosstive::platforms(ios)]`.
- Android-only members end in `_android` in Rust and `Android` in TypeScript,
  and carry `#[crosstive::platforms(android)]`.
- tvOS-only members end in `_tvos` in Rust and `TVOS` in TypeScript, and carry
  `#[crosstive::platforms(tvos)]`.
- A member that some platforms lack, without being specific to one, carries
  `#[crosstive::platforms(...)]` with the ones that have it and no suffix:
  `address` in Location is `platforms(android, ios, tvos)` because browsers
  have no address lookup. Limit a member that could only do nothing or fail on
  a platform, and keep one whose answer is true there.
- Where a member is missing, a synchronous one returns `null`, an event never
  fires, and an async one rejects with `unavailable`.
- Cross-platform members carry no suffix.
- Fields inside a platform-specific type do not repeat the suffix.

The generator rejects a suffix without the attribute and the attribute without
the suffix.

### Native Requirements

What a member needs from the app is declared on it:
`#[crosstive::requires(ios = "NSFaceIDUsageDescription", android = "android.permission.USE_BIOMETRIC")]`.

- The iOS value is an `Info.plist` key. The app supplies its text under
  `ios.infoPlist` in `crosstive.json`; a module never does.
- The Android value is a permission name, written as a `<uses-permission>`.

Every `crosstive build` applies the declarations to the native projects, and
`crosstive doctor` reports one that is missing. A module does not run
JavaScript against the native project. What a third-party SDK needs (Swift
packages, URL schemes, Android values) is declared in `crosstive-module.json`:
see
[What An SDK Needs From The App](../../knowledge/internal/04-modules.md#what-an-sdk-needs-from-the-app).

### Views

A module that draws something declares a view: a second trait in the same
spec crate, which becomes a React component.

```rust
/// Draws colored boxes.
#[crosstive::module(name = "Swatches", kind = "platform")]
pub trait Swatches {}

/// A colored box with a label.
#[crosstive::view(name = "Swatch", props = SwatchProps)]
pub trait Swatch {
    /// Blinks the box `times` times.
    fn flash(&self, times: u32);

    /// The box was pressed.
    #[crosstive::event]
    fn pressed(&self) -> SwatchPress;
}
```

```tsx
<Swatch
  ref={swatch}
  style={{ height: 64 }}
  label="Hello"
  tone="warm"
  onPressed={(event) => {}}
/>;
swatch.current?.flash(2);
```

- `props` names a record of the crate. Each field is a prop; an `Option`
  field may be left out. A field cannot be named `style`, `ref`, `key`, or
  `children`, or like an event's handler.
- A method is a command, called on a `ref` to the component. It is a plain
  `fn` that returns nothing; a view answers through an event.
- An event is declared as on a module and arrives at the prop `on<Event>`. One
  that returns nothing, `fn started(&self);`, calls the prop without a value.
- The component also takes the props of React Native's `View`. Its size
  comes from `style`; the native view fills it and is clipped to it, with
  the corners of `borderRadius`, unless `style` sets `overflow: 'visible'`.
- `#[crosstive::platforms(...)]` under `#[crosstive::view]` limits the view
  to those platforms. Elsewhere the component draws an empty `View`.
- Only a `kind = "platform"` module declares views. Its trait may be empty
  when the views are all it offers.

Props reach the native view a moment after React shows the component, not in
the same frame, so a native animation cannot drive a prop. `style` can. A
prop that holds a list or a record is sent again whenever the app passes a
new object, so the app keeps the same object while the value is the same.

What the author writes for a view is in
[What A View Needs](../../knowledge/internal/04-modules.md#what-a-view-needs).

## Generation

```text
modules/*/spec/*.rs ──▶ IR (JSON) ──▶ plugins
                                      ├─ TypeScript: facade, .d.ts
                                      ├─ C: header of the module's C ABI
                                      ├─ C++: JSI glue (C++ TurboModule)
                                      ├─ Rust: C ABI over the trait (rust kind)
                                      ├─ Swift: types, protocol, C ABI bridge (platform kind)
                                      ├─ Kotlin: types, interface, JNI bridge (platform kind)
                                      └─ packaging: podspec, CMake, Gradle, react-native.config.js
```

- The generator reads `spec/` only. Implementation code cannot change
  generated output.
- `crates/crosstive-ir` owns the IR. Each module commits its snapshot as
  `modules/<name>/spec.ir.json`; the semver audit and the docs API reference
  read that file.
- One manifest, `crates/crosstive-codegen/src/manifest.rs`, owns the path of
  every generated file and the list of directories that hold modules. No
  second list exists anywhere else.
- Every generated file except the JSON snapshot starts with a header that
  says it is generated, must not be edited, and is regenerated with
  `bun run generate`.
- `generated/`, `src/index.ts`, `types/index.d.ts`, `spec.ir.json`,
  `react-native.config.js`, and `*.podspec` in a module directory belong to
  the generator. A file there that it no longer writes is removed.

### Adding A Language Or A Platform

The design is in
[ADR 0007](../../knowledge/decisions/0007-module-c-abi-and-platform-plugins.md).

**A language** (`crates/crosstive-codegen/src/lang/`):

1. Implement `Generate` in a new file. Implement `Language` too when the
   plugin declares the module's API for developers: `map_type`,
   `escape_keyword`, `field_name`, `generate_record`, `generate_enum`,
   `generate_error`.
2. Add the output paths to `manifest.rs`.
3. Register the plugin in `lang::plugins()`.
4. Run `bun run generate` and review the new files in both fixtures. They are
   the golden output.

**A platform**:

1. Add its row to `crosstive_ir::PLATFORMS`.
2. Add a host adapter under `packages/core/cpp/crosstive/host/`.
3. Write its packaging plugin in `crates/crosstive-codegen/src/platform/` and
   register it in `platform::plugins()`.
4. For platform-kind modules, add the language plugin that implements the C
   ABI there and its runtime inside `packages/core`.
5. Add its Rust targets to `crosstive build-rust`.

## Fixtures

`fixtures/echo` (rust kind) and `fixtures/host` (platform kind) declare the
same members over every supported type, plus platform-only members and a
native requirement. `fixtures/swatch` declares a view. Their committed
generated files are the generator's golden output: `bun run generate:check`
fails when the generator's output for them changes. `apps/example` builds and
runs all three on device.

`crates/crosstive-codegen/tests/spec_errors.rs` holds one case per mistake the
generator rejects, with the exact message.

## Commands

| Command                     | Purpose                                                           |
| --------------------------- | ----------------------------------------------------------------- |
| `bun run generate`          | Regenerate everything. Always finish with this one.               |
| `bun run generate:check`    | Fail when regeneration differs from the committed files.          |
| `bun run build:rust`        | Build the prebuilt Rust libraries of every rust-kind module.      |
| `bun run audit:spec-semver` | Fail when a breaking spec change does not match the version bump. |

Breaking changes are a removed member, a changed type, a new required
argument, or a removed enum value, compared against the last stable release's
IR. `compatibility.json` names the oldest stable release the audit compares
against; it is `null` until the first stable release, and the audit compares
nothing until then.
