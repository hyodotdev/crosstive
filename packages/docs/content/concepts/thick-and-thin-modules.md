---
title: Thick and thin modules
description: The two kinds of module, where each one's code lives, and how to choose.
---

A module's spec says where its implementation lives. The API an app sees is
the same either way.

|                | Thick module                                                              | Thin module                                   |
| -------------- | ------------------------------------------------------------------------- | --------------------------------------------- |
| Spec attribute | `kind = "rust"`                                                           | `kind = "platform"`                           |
| Implemented in | Rust, once                                                                | Swift, Kotlin, and TypeScript, once each      |
| Good for       | Logic that is the same everywhere: storage engines, parsing, cryptography | Platform APIs: sensors, biometrics, system UI |
| Ships          | A prebuilt static library per native platform and a WebAssembly module    | Swift, Kotlin, and TypeScript source          |
| Author needs   | Rust, and the Rust targets for iOS, Android, and the web                  | Xcode, Android Studio, and Rust to generate   |
| Examples       | [`Kv`](/modules/kv), [`Crypto`](/modules/crypto)                          | [`Device`](/modules/device)                   |

## Thick: one Rust implementation

The module implements its trait in Rust. `crosstive build-rust` compiles it
into an XCFramework for iOS, a static library per Android architecture, and a
WebAssembly module for the web, and the npm package carries those files. An
app that installs the module links or loads them; it never compiles Rust.

Behavior is identical on every platform because it is the same code. A fix
lands once. The web runs it on one thread, which limits what it can do there;
see [the web](/guides/thick-module#on-the-web).

## Thin: Swift, Kotlin, and TypeScript

The module implements a generated Swift protocol and a generated Kotlin
interface, and exports one TypeScript function per member for the web. The
author writes platform code the way they already do; the generated bridge
converts values and reports errors.

Nothing in the call path is Rust. The Rust trait is only the contract the
bindings are generated from.

## Choosing

Start from what the code touches. If it calls `UIDevice`, `BiometricPrompt`,
or any API only one platform has, it is thin. If it would be the same
algorithm in Swift and Kotlin, write it once and make it thick.

One module is one kind. A feature that needs both, such as a Rust engine that
also reads a platform setting, is two modules today.
