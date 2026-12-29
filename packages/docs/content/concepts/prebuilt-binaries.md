---
title: Prebuilt binaries
description: Why an app that uses Crosstive never installs Rust, and what each npm package carries.
---

Two things in Crosstive are compiled Rust: the `crosstive` command and the
modules implemented in Rust. Both reach you already built.

## The command

`npx crosstive` runs a small Node launcher from the `crosstive` package. The
launcher starts the binary for your machine, which comes from one of these
packages:

| Package                       | Machine                |
| ----------------------------- | ---------------------- |
| `@crosstive/cli-darwin-arm64` | macOS on Apple silicon |
| `@crosstive/cli-darwin-x64`   | macOS on Intel         |
| `@crosstive/cli-linux-x64`    | Linux on x64           |
| `@crosstive/cli-linux-arm64`  | Linux on arm64         |
| `@crosstive/cli-win32-x64`    | Windows on x64         |

They are optional dependencies of `crosstive`, and each declares the `os` and
`cpu` it runs on, so your package manager installs one and skips the rest.
Nothing is downloaded after install, and no install script runs.

If the launcher finds no binary it exits with the error code
`BINARY_NOT_FOUND`. The usual causes are an install with optional
dependencies turned off or a machine not in the table.

## Modules implemented in Rust

A thick module's package contains its compiled code:

- an XCFramework with the iOS device and simulator libraries
- one static library per Android architecture
- one WebAssembly module for the web

React Native autolinking adds the native libraries to your app's build like
any other native library. On the web, Metro bundles the WebAssembly module as
an asset, and the page downloads it when the app starts. `crosstive doctor` reports
`modules/prebuilt-library-missing` when a package lacks the library for an
architecture your app builds.

These packages are larger than a JavaScript library because they hold a
static library for every architecture. Your app links only the code it uses.

## What the `crosstive` package carries

Besides the launcher, `crosstive` holds the runtime every module shares: a
small JavaScript runtime, C++ headers, the Swift and Kotlin runtimes that
modules written in those languages use, and the web runtime that loads each
module in the browser. Autolinking installs the native parts
with the package. Install one version of it per app.

## Who does need Rust

Only a contributor to the Crosstive repository, where the CLI that generates the
bindings is built from source. A thick module also needs the Rust targets of the
phones, for `crosstive build-rust`. App developers need none of it.
