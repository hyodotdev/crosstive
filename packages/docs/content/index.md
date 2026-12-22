---
title: Crosstive
description: A framework for React Native apps. Native modules are specified once in Rust, and every native project is built from one config file.
---

## Why Crosstive?

- **Direct calls.** On iOS and Android a module is a C++ TurboModule on the
  React Native New Architecture, so a synchronous member returns in the same
  call.
- **Screens from files.** Each file under `app/` is a screen at its URL, and
  [paths are checked as you type](/guides/navigation#paths-are-checked).
- **Native projects from one file.** Every build writes `ios/`, `android/`,
  and `web/` from [`crosstive.json`](/cli/build#crosstive-json). No step runs
  before it.
- **Nothing extra to install.** Modules ship
  [prebuilt](/concepts/prebuilt-binaries), so an app needs no Rust, and a new
  iOS app needs no CocoaPods.
- **No crash on a platform a module lacks.** A call returns `null` or does
  nothing, a promise rejects with the code `unavailable`, and
  [the types say so](/concepts/js-boundary-and-threads#platform-only-members).
- **Plain React Native.** Crosstive has no bundler, dev client, or cloud
  service of its own, and [other libraries](/guides/libraries) install beside
  it.

[Why Crosstive?](/why) explains why there is another React Native framework and
when Expo fits better. See also [how the pieces fit together](/concepts/how-it-works).
Apple TV needs [react-native-tvos](/cli/build#apple-tv).

## One Rust trait, typed on every side

A module's API is a Rust trait. The TypeScript you import and the C++, Swift,
and Kotlin that carry each call are generated from it, so they cannot disagree.

```rust
#[crosstive::module(name = "Kv", kind = "rust")]
pub trait Kv {
    fn get(&self, key: String)
        -> Result<Option<String>, KvError>;

    fn set(&self, key: String, value: String)
        -> Result<(), KvError>;
}
```

```ts
import { Kv } from "@crosstive/kv";

Kv.set("theme", "dark");

// Returned in the same call, with its type.
const theme: string | null = Kv.get("theme");
```
