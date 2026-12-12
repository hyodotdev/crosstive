# 0007: One C ABI per module, and platforms as plugins

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

Stage 1 targets iOS and Android, and Hyo asked that later platforms such as
Windows and Linux can be added without redesign. The generator therefore needs
one place where "which platform" and "which implementation language" stop
mattering to the rest of the code.

## Decision

**The seam is a C ABI that the generator writes per module.** Everything above
it is shared; everything below it is one plugin per language or platform.

```text
TypeScript facade            generated, shared by every platform
C++ JSI glue                 generated, shared by every platform
──────── module C ABI: generated/c/cts_<module>.h ────────
Rust glue        (kind = "rust")      one implementation for every platform
Swift bridge     (kind = "platform")  iOS
JNI + Kotlin     (kind = "platform")  Android
```

The C ABI, as generated today:

- Symbols are `cts_<module>_<member>`.
- Numbers and `bool` pass by value. `String` and `Vec<u8>` pass as a pointer
  and a length. Every other type passes as bytes in the wire format
  ([0008](0008-wire-format-below-the-c-abi.md)).
- A sync member returns a status: `0` success, `1` the member's own error
  (wire-encoded), `2` an internal failure (a UTF-8 message).
- An async member takes a context and a `done` callback and may call it from
  any thread, exactly once.
- An event has `_subscribe(context, emit, ...)` and `_unsubscribe(context)`.
- The side that allocates a buffer frees it, through `cts_<module>_free`.

**A platform is a row of data.** `crosstive_ir::PLATFORMS` lists each
platform's id, its member-name suffixes, and the language a thin module is
written in there. The IR stores platform ids as strings and never names a
platform in a field, so adding a row changes no IR type.

**Generator code is split by what changes.**

| Plugin group                      | Trait                  | One per                | Writes                                                 |
| --------------------------------- | ---------------------- | ---------------------- | ------------------------------------------------------ |
| `crosstive-codegen/src/lang/`     | `Generate`, `Language` | Language or glue layer | API declarations and the code on one side of the C ABI |
| `crosstive-codegen/src/platform/` | `Generate`             | Platform               | Build files that make the module installable there     |

**Adding a platform** (for example Windows) is:

1. A row in `crosstive_ir::PLATFORMS`.
2. A host adapter under `packages/core/cpp/crosstive/host/`: how the C++ glue
   reaches the JS thread and reports the app's data and cache directories.
3. A packaging plugin in `platform/` that writes that platform's build files.
4. For thin modules only: a language plugin that implements the C ABI in the
   platform's language, and a small runtime for it inside `packages/core`
   ([0011](0011-runtime-and-cli-distribution.md)).
5. A build target in `crosstive build-rust` for thick modules.

A thick module needs no new module code for a new platform: its Rust
implementation and its C++ glue are already platform-neutral.

## Evidence

- The same generated C++ file runs on iOS and Android for both module kinds.
  `apps/example` passed 102 checks on the iOS simulator and 104 on the Android
  emulator on 2026-12-07 with the Rust fixture (`Echo`) and the Swift/Kotlin
  fixture (`Host`).
- The Kotlin plugin and both packaging plugins were added after the Swift
  plugin without changing the TypeScript, C, C++, Rust, or Swift plugins.
- React Native for Windows and macOS use C++ TurboModules over JSI, so the
  shared layers should apply there. Neither was built or run; this rests on
  their documentation only.

## Consequences

- The C ABI is internal. It can change between releases because every side of
  it is generated from the same spec in the same run.
- A platform that cannot host JSI (none is planned) would need a new layer
  above the C ABI, not a new plugin below it.
- Each thin-module language costs one plugin and one runtime package. Rust
  modules cost only a build target.

## Alternatives

- **Per-platform C++ glue.** Lets each platform use its natural types
  (`NSString`, `jstring`) with no intermediate ABI, and duplicates every
  conversion per platform.
- **Platform ids as an enum in the IR.** Type-safe, and every new platform
  becomes a change to the IR's JSON shape and to every `match`.
