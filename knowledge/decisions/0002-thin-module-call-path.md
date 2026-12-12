# 0002: Thin modules call C++ → Swift / Kotlin with no Rust in the path

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

A thin module's contract is a Rust trait, and its implementation is Swift and
Kotlin. Two call paths can connect JavaScript to that implementation:

- **Direct:** JS → C++ (JSI) → Swift over a C ABI, or → Kotlin over JNI.
- **Always through Rust:** JS → C++ (JSI) → generated Rust proxy → Swift /
  Kotlin. Every module then looks the same to the C++ layer.

The Stage 0 spike (`apps/spike`, removed since) implemented both, plus the thick path
(JS → C++ → Rust), for the same functions and measured them.

## Decision

Thin modules use the direct path. Rust is not compiled, linked, or called for a
thin module.

The Rust trait stays the contract. When a thick module needs a platform
feature, the generator emits a Rust proxy that calls the same Swift and Kotlin
implementation. That proxy is the only place the "through Rust" path exists.

## Evidence

Release builds with Hermes, React Native 0.88.1, Rust 1.100.1, on an Apple
M1 Pro host: iOS 26.5 simulator and an Android 14 (API 34) arm64 emulator, run
on 2026-12-07. Values are nanoseconds per call, the median of five rounds. All
18 correctness checks passed on both platforms.

| Case                      | iOS Rust | iOS Swift | iOS Rust→Swift | Android Rust | Android Kotlin | Android Rust→Kotlin |
| ------------------------- | -------: | --------: | -------------: | -----------: | -------------: | ------------------: |
| `add(f64, f64)`           |      104 |       102 |            102 |           96 |            155 |                 150 |
| `echo`, 16 ASCII chars    |      161 |       197 |            248 |          220 |            450 |                 658 |
| `echo`, 16 Korean + emoji |      530 |       588 |            702 |          627 |            491 |               1,187 |
| `echo`, 1 KB ASCII        |    2,967 |     2,695 |          3,499 |        3,005 |          2,640 |              10,000 |
| `xor`, 64 B               |      232 |       675 |              — |          298 |            602 |                   — |
| `xor`, 64 KB              |   14,549 |   227,803 |              — |       33,077 |        113,799 |                   — |
| async round trip          |   11,193 |    13,461 |              — |       29,834 |        196,216 |                   — |

Baselines: an empty JSI host function costs 87 ns on both platforms, a plain
JS function call 6–12 ns, and an already-resolved JS promise 744–823 ns.

What the numbers show:

- **A JSI call costs about 90 ns before any work.** Rust adds 10–20 ns for
  numbers. Swift adds the same; Kotlin adds about 70 ns for the JNI call.
- **Routing a thin call through Rust is free for numbers and costs on
  strings.** On iOS it adds 19–30% to `echo`. On Android it adds 46% for short
  ASCII, 140% for non-ASCII, and 280% for 1 KB (10.0 µs against 2.6 µs).
- **The Android string cost is structural.** Hermes and Java both store
  UTF-16, and the direct path passes it through unchanged. A Rust `String` is
  UTF-8, so the proxy path transcodes twice per direction. The spike's
  transcoder is unoptimized, so the gap would shrink with a tuned one but not
  close.
- **Long strings are dominated by JSI itself:** about 3 µs per 1 KB on every
  path.
- **`xor` at 64 KB and the Kotlin async number measure the implementation, not
  the boundary:** the Swift and Kotlin `xor` are plain per-byte loops, and the
  Kotlin async path dispatches through `Dispatchers.Default`.

Speed is not the main argument. The direct path lets a thin module build with
the generator alone, with no Rust toolchain and no Rust static library in the
app, which is a requirement of the project brief.

Raw reports and screenshots are on the development machine under
`agent-logs/crosstive/claude/{runs,captures}` and are reproduced with the
commands in [`apps/spike/README.md`](../../apps/spike/README.md).

### Limits of this evidence

- Simulator and emulator only. Physical-device numbers are unverified.
- One run per platform is reported. Three iOS runs agreed within 5% on `add`
  and `echo`; `xor` and the async round trip varied by up to 2x between runs.
- Another build was running on the host during part of the measurement.
- No records, enums, or collections crossed the boundary; only numbers,
  strings, bytes, a promise, and an event.

## Findings for Stage 1

These came out of building the spike and bind the generator's design:

1. **Do not hand Java-heap memory to JS.** Returning a Kotlin direct
   `ByteBuffer` as a zero-copy `ArrayBuffer` crashed the app: each buffer stays
   on the 192 MB Java heap until Hermes collects the `ArrayBuffer`, and Hermes
   cannot see Java heap pressure. That heap holds about 3,000 buffers of 64 KB,
   and the 64 KB benchmark ended in `OutOfMemoryError`. It was also slower for small payloads (8.9 µs
   against 0.6 µs at 64 B). Kotlin modules exchange `ByteArray`, copied into
   native memory that the `ArrayBuffer` owns.
2. **Check for a pending Java exception after every JNI call** and rethrow it
   as a JS error. The crash above became an abort because the first version of
   the spike did not.
3. **A C++ TurboModule needs no React Native Codegen spec.** Filling
   `methodMap_` with raw JSI invokers works on both platforms, so crosstive's
   TypeScript stays generated from Rust. iOS registration goes through
   `codegenConfig.ios.modulesProvider`; the app-level Android registration
   edits `OnLoad.cpp`. Registration from a library through autolinking is
   unverified.
4. **Rust panics stop at the boundary.** `catch_unwind` in the C ABI turned a
   panic into a JS `Error` with a `code`, and the module kept working.
5. **JS functions must be released on the JS thread.** The spike holds
   promise resolvers and event listeners in `shared_ptr` and drops them inside
   `CallInvoker::invokeAsync`. It does not handle runtime teardown while a
   call is pending; Stage 1 must.
6. **Prebuilt iOS libraries need an `x86_64` simulator slice.** A release
   simulator build links every architecture.
7. **Platform string encodings differ by design.** C++ → Swift passes UTF-8;
   C++ → Kotlin passes UTF-16. The generated C++ picks per platform.

## Consequences

- The generator has two back ends below the shared C++ layer: Rust `extern
"C"` for thick modules and Swift C ABI / JNI for thin ones.
- Thin modules ship no Rust artifact. `crosstive module new --kind platform`
  can target authors who never install Rust.
- A thick module that calls a thin one pays the proxy cost measured above,
  including the Android string transcoding. Module authors should keep such
  calls coarse.

## Alternatives

- **Always through Rust.** One uniform path, at the cost shown in the table,
  a Rust build for every module, and a Rust static library in every app.
