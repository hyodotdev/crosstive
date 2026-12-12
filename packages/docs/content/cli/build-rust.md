---
title: crosstive build-rust
description: Build the prebuilt iOS and Android libraries and the WebAssembly module of every module implemented in Rust.
generated: flags build-rust
---

```bash
bun run crosstive build-rust
```

For each module with `kind = "rust"`, builds what an app links and puts it in
the module's `rust/dist/`:

- **iOS and tvOS:** one XCFramework with a device slice and a simulator slice
  for arm64 and x86_64 on iOS, and, when the module targets tvOS, a device
  slice and an arm64 simulator slice for Apple TV. Rust has no Intel tvOS
  simulator target.
- **Android:** one static library per architecture.
- **Web:** one WebAssembly module, `web/cts_<module>.wasm`, optimized for
  size.

The iOS, tvOS, and Android libraries leave out the debug info and LLVM
bitcode that Rust's prebuilt standard library carries, which keeps each to
about a sixth of its size.

Only module authors run it. An app installs the result from npm.

## While you iterate

Build only what your test device needs:

```bash
bun run crosstive build-rust --platform android --android-abi arm64-v8a
```

A release builds every platform and every Android architecture.

## What it needs

- Rust installed with [rustup](https://rustup.rs). The command adds the Rust
  targets for the platforms you build and no others. The `llvm-tools`
  component strips the libraries; rustup installs it from the repository's
  `rust-toolchain.toml`.
- Xcode for iOS.
- The Android NDK for Android.

It uses the network: `rustup target add` downloads the targets your
toolchain lacks, and Cargo downloads the crates in `Cargo.lock`.
Build progress goes to stderr. A failed build or a missing rustup is
`BUILD_FAILED`; a directory with no `modules/` is `NO_MODULES`.
