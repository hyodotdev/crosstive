# 0008: Compound values cross the C ABI in an internal wire format

## Status

Accepted. Approved by Hyo on 2026-12-08. It narrows two statements that earlier
documents made more broadly; see [What this changes](#what-this-changes).

## Context

[0007](0007-module-c-abi-and-platform-plugins.md) puts one C ABI between the
shared C++ glue and each implementation language. Numbers, strings, and bytes
fit a C signature directly. Records, enums with data, options, lists, and maps
do not: a C struct for each would need a matching layout, ownership rule, and
free function in C++, Rust, Swift, and Kotlin, and Kotlin cannot read a C
struct without a JNI call per field.

## Decision

- **JavaScript never serializes.** The TypeScript facade passes plain JS
  values. The generated C++ reads and writes them with JSI directly, one
  function per type.
- **Below the C ABI, a compound value is one byte buffer** in a
  little-endian, unaligned, untagged format: fields in declaration order, a
  `u32` length before strings, bytes, lists, and maps, a `u32` variant index
  for enums, and one tag byte for options. The format is documented in
  `crates/crosstive-runtime/src/wire.rs`. It carries no version because both
  sides are generated from the same IR and ship together.
- **Direct arguments stay direct.** A number is a C number. A top-level
  `String` or `Vec<u8>` is a pointer and a length. A `Vec<u8>` argument is
  borrowed from the JS `ArrayBuffer` for the call, and a returned one becomes
  an `ArrayBuffer` that owns the native memory, with no copy on the Rust and
  Swift paths.
- **Strings are UTF-8 on every path**, including Kotlin.
- **Async members run on a small thread pool** in `crosstive-runtime`
  (2 to 8 threads). Each call polls its future to completion on one worker and
  settles through `CallInvoker::invokeAsync`.
- **A thick module's Rust code is a static library** linked into the app's
  native library on Android and wrapped in an XCFramework on iOS.

## Evidence

Release builds with Hermes, React Native 0.88.1, Rust 1.100.1, Apple M1 Pro
host, 2026-12-07: iOS 26.5 simulator and an Android 14 (API 34) arm64 emulator
that had just booted. Nanoseconds per call, the median of five rounds, from
`apps/example`. The same run passed 102 checks on iOS and 104 on Android.

| Case                        | iOS Rust | iOS Swift | Android Rust | Android Kotlin |
| --------------------------- | -------: | --------: | -----------: | -------------: |
| `ping()`                    |       93 |       123 |           90 |            146 |
| `add(f64, f64)`             |      112 |       141 |          108 |            213 |
| `String`, 16 ASCII          |      168 |       354 |          227 |            489 |
| `String`, 16 Korean + emoji |      553 |       754 |          592 |            976 |
| `String`, 1 KB ASCII        |    2,741 |     2,952 |        2,730 |          5,468 |
| `Vec<u8>`, 64 B             |      287 |       522 |          389 |            596 |
| `Vec<u8>`, 64 KB            |    8,235 |    45,147 |       44,342 |        187,304 |
| `Option<String>`            |      338 |       910 |          517 |            766 |
| plain enum                  |      245 |       319 |          539 |            512 |
| `Vec<i32>`, 100 items       |    6,666 |    13,983 |        6,856 |         15,624 |
| record, 10 fields, nested   |    5,779 |     8,712 |        7,491 |         10,407 |
| async round trip            |   17,505 |    24,409 |      362,208 |        233,075 |

Baselines: a JS function call 59–67 ns, an already-resolved promise
896–992 ns.

What the numbers show:

- **The wire format costs 0.2–0.4 µs on a small value** over a plain call
  (`Option<String>` against `String`, the enum against `add`).
- **A record with ten fields, three of them collections, round-trips in
  6–10 µs.** No comparison against a direct-struct ABI was built, so how much
  of that the wire format accounts for is not measured.
- **Rust and the platform languages are within about 2x of each other** on
  every wire-encoded case.
- **Kotlin strings cost about 2x Rust strings.** The spike passed UTF-16 to
  Kotlin and measured parity at 1 KB
  ([0002](0002-thin-module-call-path.md)); the generator passes UTF-8 and pays
  one transcode per direction.
- **One async call at a time is slow on Android, and the cause is not this
  runtime.** Both paths take 0.2–0.4 ms on the emulator against 17–24 µs on
  iOS. The [physical device](#physical-android-device) run shows React
  Native's own async module costs the same or more.
- **`Vec<u8>` at 64 KB measures the fixtures' XOR loops** more than the
  boundary; the Kotlin path also copies into and out of a `ByteArray`.

One change came out of measuring: the Kotlin wire reader used Kotlin's strict
UTF-8 decoder, which made `Option<String>` cost 3.5 µs and the record 27.7 µs.
It now uses the platform decoder.

### Physical Android device

A Pixel 2 (Snapdragon 835, Android 11), release build, 2026-12-07. All 104
checks passed as an `arm64-v8a` app and again as a 32-bit `armeabi-v7a` app.
Nanoseconds per call on `arm64-v8a`; the async rows give the range of two or
three runs, the others the median of three.

| Case                             |            Rust |          Kotlin |
| -------------------------------- | --------------: | --------------: |
| `ping()`                         |             346 |             721 |
| `add(f64, f64)`                  |             394 |             794 |
| `String`, 16 ASCII               |             790 |           2,789 |
| `String`, 16 Korean + emoji      |           1,963 |           6,729 |
| `String`, 1 KB ASCII             |          12,526 |          33,424 |
| `Vec<u8>`, 64 B                  |           1,966 |           3,308 |
| `Vec<u8>`, 64 KB                 |          59,095 |         149,034 |
| `Option<String>`                 |           1,456 |           3,735 |
| plain enum                       |             985 |           2,083 |
| `Vec<i32>`, 100 items            |          26,733 |          35,528 |
| record, 10 fields, nested        |          27,065 |          44,218 |
| async, one call at a time        | 493,000–496,000 | 599,000–654,000 |
| async, 100 calls started at once |   16,700–18,000 |   21,800–26,900 |

Baselines on the same device: a JS function call 214 ns, an already-resolved
promise 3.5 µs, and `AccessibilityInfo.isScreenReaderEnabled()`, an async
method of a module that ships with React Native, 588,000–678,000 ns.

- **A 2017 phone is 3–4x slower than the emulator on an M1 host** for every
  synchronous case, with the same ratios between cases.
- **One async call at a time costs about 0.5 ms because each call wakes two
  sleeping threads**, the worker and then the JS thread. React Native's own
  async module costs 0.6 ms for the same reason. With 100 calls in flight the
  threads stay awake and a call costs 17–27 µs.
- **Kotlin strings cost 2.7–3.5x Rust strings on the device**, more than on
  the emulator. This is the UTF-8 transcode and the `ByteArray` copies named
  under [What this changes](#what-this-changes).
- **The thread pool was left as it is.** A variant that hands each job to the
  most recently parked worker made no difference to one call at a time and
  was 2.7x slower with 100 calls in flight (41–56 µs), so it was dropped.

### Two Rust modules in one app

An app with the `Echo` fixture and a renamed copy of it linked and ran on both
platforms, each module answering sync and async calls. Both static libraries
came from the same toolchain, so the linker saw identical copies of the Rust
standard library and kept one. Libraries built by different Rust versions were
not tested.

### Limits of this evidence

- One physical Android device. No physical iOS device.
- The `x86` and `x86_64` Android libraries and the iOS device slice build but
  were not run.

## What this changes

- **Brief 5.3 and `02-architecture.md` say "no JSON serialization at the
  boundary."** That holds at the JS boundary, which is where the cited Prisma
  lesson applies. Below the C ABI there is now a binary encoding step for
  compound values. Whether that satisfies the rule's intent is Hyo's call.
- **[0003](0003-binding-backend.md) rejects uniffi-bindgen-react-native partly
  for serializing every non-primitive value.** The difference kept here is
  that the encoding happens in C++ after a direct JSI read, not in TypeScript
  with an extra JSI call per string, and that numbers, strings, and bytes
  never go through it.
- **[0003](0003-binding-backend.md) planned UniFFI's `RustFuture` protocol.**
  The runtime uses a thread pool and `block_on` instead. A member that awaits
  for a long time holds one of at most eight workers. No cancellation exists.
- **[0002](0002-thin-module-call-path.md) finding 7 expected UTF-16 for
  Kotlin.** The generator uses UTF-8 everywhere, which keeps one string path in
  the C++ glue.
- **`02-architecture.md` says an AAR with a `.so` per ABI.** The generator
  links a static library per ABI into the app's native library instead,
  because React Native's autolinking builds a C++ module that way
  ([0009](0009-react-native-packaging.md)). An AAR was not built.

## Consequences

- One reader and one writer per type per language, all generated. A mismatch
  between sides is a generator bug, and the reader reports leftover or missing
  bytes instead of reading out of bounds.
- A record crossing the boundary is copied twice: JS to bytes, bytes to the
  native value. Members that move large structured data many times a second
  should take `Vec<u8>`.
- Every Rust module in an app must come from a compatible toolchain until the
  mixed-toolchain case is tested or the modules share one prebuilt runtime.

## Alternatives

- **C structs per type.** No encoding step, and four hand-matched layouts and
  ownership rules per type; Kotlin would still need JNI calls per field.
- **JSI values passed to the implementation.** Fast for Swift through C++
  interop, impossible for Kotlin without JNI per field, and it would tie Rust
  code to the JS thread.
- **UTF-16 for Kotlin.** Recovers the spike's string numbers at the cost of a
  second string path in the generated C++.
