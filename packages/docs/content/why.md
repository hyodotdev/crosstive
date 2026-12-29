---
title: Why Crosstive?
description: Why React Native needs another framework, what Crosstive does about the native half of an app, and when Expo is the better choice.
---

You write a React Native app in TypeScript, and the compiler checks it as you
type. Half of the app is native, though: the modules you install, and the Xcode
and Gradle projects around them. A mistake there shows up on someone's phone.

Crosstive is a framework for that half. Each module starts from one Rust spec,
and the spec reaches all the way to your app: the types in your editor, the code
on each platform, and the native project around it.

## Why another React Native framework

React Native's own guide
[recommends a framework](https://reactnative.dev/docs/environment-setup) for a
new app, and the one it names is Expo. For many apps that is the right answer.

One job is still open: no tool keeps the whole native half in step with the
TypeScript you read. Frameworks build the app, but a module's API is written
once per platform. Module tools check that API, but stop before the app around
it, and most of them before the web.

Crosstive does both from one spec. It produces the types, the bindings to native
code, the permissions a build adds to your app, and the table of where a call
works.

[The other tools](#compared-with-everything-else) and
[the objections](#fair-objections) are below.

## The problem: one function, described three times

Say a module reads the battery level. Its author describes the same function
in three languages:

```ts
// TypeScript: what your editor believes
level(): number;
```

```swift
// Swift: what an iPhone does
func level() -> Double?
```

```kotlin
// Kotlin: what an Android phone does
fun level(): Double
```

On iOS the level can be missing, and TypeScript does not know. Your app
compiles, your own phone works, and `level().toFixed()` crashes for a user.

In Crosstive the author writes the function once, in Rust:

```rust
fn level(&self) -> Option<f64>;
```

The rest is generated from that line, so your editor shows the truth:

```ts
level(): number | null;
```

When the Swift or Kotlin behind it no longer fits, the module does not compile.
Errors work the same way: a `catch` block knows every `code` it can meet. You
import TypeScript as usual; only a module's author reads the Rust.
[Rust as the source](/concepts/rust-as-source) shows the whole path.

## What else changes for you

### Rust for logic, Swift and Kotlin for the device

Storage and hashing do not depend on the platform, so Crosstive
[writes them once in Rust](/concepts/thick-and-thin-modules). On a phone your
JavaScript reaches that code through C++, with no Swift or Kotlin in between. In
the browser the same code runs as WebAssembly. It arrives compiled, so your app
needs no Rust.

Most of what an app asks for is different. Location, photos, and biometrics
belong to the system, and the system speaks Swift and Kotlin. Those modules are
written in Swift and Kotlin, against the same kind of Rust spec.

From your side there is one kind of module:

```ts
import { Crypto } from "@crosstive/crypto"; // Rust
import { Device } from "@crosstive/device"; // Swift and Kotlin

const hash = Crypto.digest("sha256", "hello");
const model = Device.model();
```

### The spec does not stop at the module

A working module is not yet a feature in your app. Location also needs a
permission in the Android project, and a sentence iOS shows the user. The
spec names both. A build adds the permission, and stops while the sentence is
missing:

```text
Set these keys under `ios.infoPlist` in crosstive.json, with the text iOS
shows the user: `NSLocationWhenInUseUsageDescription` (needed by
@crosstive/location).
```

You hear it from the build, not from a crash on the first tap.

### You stop maintaining native projects

An app's name, icons, permissions, and identifiers live in one file:

```json
{
  "name": "MyApp",
  "version": "1.0.0",
  "ios": { "bundleIdentifier": "com.example.myapp" },
  "android": { "package": "com.example.myapp" }
}
```

`npm run ios` writes the Xcode project from it and builds. Android and the web
work the same way. There is no step to remember before a build and nothing to
merge after an upgrade. [What a build does](/getting-started/build) has the
details, and Swift or Kotlin of your own goes in
[`native/`](/getting-started/native-code).

### You install features, not a way to write them

`npx crosstive add location` installs a finished module. The official modules,
[the router](/guides/navigation), and the build share one version, and only the last
number of a package with a fix of its own is higher, so there is no table of versions
that fit each other.

### A missing feature does not crash the app

A browser has no Android API level. Asking for one is safe, and the type
reminds you to handle it:

```ts
import { Device } from "@crosstive/device";

// A number on Android, null everywhere else.
const apiLevel = Device.sdkIntAndroid();
```

An event that a platform lacks stays silent, and a Promise rejects with the code
`unavailable`. [One table](/modules#platforms) shows where every module works.

### It is still React Native

A module is a C++ TurboModule on the New Architecture, and the screens are
React Native's own. [Other libraries](/guides/libraries) install beside
Crosstive.

## Compared with Expo and React Native alone

|                          | Crosstive                                                                                                                                                            | Expo                                    | React Native alone        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------- |
| A module's API           | One Rust trait                                                                                                                                                       | A definition in Swift and one in Kotlin | A TypeScript or Flow spec |
| Logic shared in a module | Rust, the web included                                                                                                                                               | Not part of the modules API             | C++, on iOS and Android   |
| Native projects          | Written by every build                                                                                                                                               | Written by `expo prebuild`, or your own | Your own                  |
| File-based routing       | [Yes](/guides/navigation)                                                                                                                                            | Yes                                     | With a library            |
| Official modules         | The device APIs an app needs: [ready now](/modules) and [how they compare](https://github.com/hyodotdev/crosstive/blob/main/modules/README.md#what-the-expo-sdk-has) | The Expo SDK                            | Core components and APIs  |
| Store builds and updates | Your machine or CI, and [updates from a host of your own](/concepts/how-it-works#updating-an-app-people-already-have)                                                | Your machine, or EAS                    | Your machine or CI        |

### Choose Crosstive when

- you want native calls that the compiler checks on every platform, the web
  included;
- you do not want to maintain Xcode and Gradle projects, or plugins that edit
  them;
- you want one official set of modules, with one API style and one
  set of rules for errors and missing platforms.

An app you have on Expo [can move](/getting-started/from-expo) and keep its
screens and its users.

### Choose Expo when

- you need an Expo module, or a library built on Expo's runtime;
- you want to open an app on a phone before building it;
- you want builds and updates from one hosted service.

## Compared with everything else

### Tools that stay on React Native

| Tool                                                                                   | What it does                                                                        | Next to Crosstive                                                                                             |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| [React Native Codegen](https://reactnative.dev/docs/turbo-native-modules-introduction) | Generates native interfaces from a TypeScript or Flow spec                          | Built in. Covers iOS and Android modules, not the app                                                         |
| [Nitro Modules](https://nitro.margelo.com/docs/what-is-nitro)                          | Generates Swift, Kotlin, and C++ from a TypeScript spec                             | The closest for modules in Swift and Kotlin. Its documentation has no web target, error codes, or permissions |
| [Craby](https://craby.rs/)                                                             | Runs Rust behind a TypeScript spec                                                  | For modules written in Rust. Not an app framework                                                             |
| [uniffi-bindgen-react-native](https://jhugman.github.io/uniffi-bindgen-react-native/)  | Generates TypeScript bindings from Rust, for React Native and the web               | The closest for modules in Rust. The better choice for a Rust library you already have                        |
| [Rock](https://www.rockjs.dev/)                                                        | Speeds up builds with a shared cache, and adds React Native to existing native apps | For teams that keep their own native projects                                                                 |
| [Re.Pack](https://re-pack.dev/)                                                        | Bundles with Rspack or webpack in place of Metro                                    | For apps that load parts of their code at run time                                                            |
| [Ignite](https://github.com/infinitered/ignite)                                        | Starts an app from a complete template                                              | A starting point, not a layer that stays                                                                      |
| [Solito](https://solito.dev/)                                                          | Shares navigation code between React Native and Next.js                             | For a web app that is built on Next.js                                                                        |

### Frameworks that replace React Native

| Framework                                                                           | What it does                                                                                            |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [Lynx](https://lynxjs.org/), from ByteDance                                         | Runs React and other frameworks on its own engine. TikTok uses it                                       |
| [Valdi](https://github.com/Snapchat/Valdi), from Snapchat                           | Compiles TypeScript components to native views, with generated Kotlin, Swift, and Objective-C           |
| [One](https://onestack.dev/), from Tamagui                                          | Runs React on its own engine, for native and the web. Can host React Native screens while you move them |
| [Flutter](https://docs.flutter.dev/resources/architectural-overview), from Google   | Draws its own interface, in Dart                                                                        |
| [Kotlin Multiplatform](https://kotlinlang.org/docs/multiplatform/kmp-overview.html) | Shares Kotlin logic, and the interface with Compose                                                     |
| [NativeScript](https://nativescript.org/)                                           | Calls native APIs directly from TypeScript                                                              |
| [Capacitor](https://capacitorjs.com/docs) and [Tauri](https://v2.tauri.app/start/)  | Run a web app in a web view, with native plugins                                                        |

Some of these also generate typed native bindings from one spec, so that idea is
not Crosstive's alone. What they ask for is a move: your screens and your React
Native libraries do not come along as they are. Look at them first when you have
neither. Crosstive is for people who want to stay on React Native.

## Fair objections

### Could Expo not do this itself?

It could. Expo Modules API 2.0, in beta, already lets the Swift compiler check
more of a module. Swift and Kotlin are still declared apart, and Expo's
[type generator](https://docs.expo.dev/modules/type-generation-reference/) reads
only the Swift side, so a difference in Kotlin goes unseen. If Expo adopts one
spec for both, this reason to choose Crosstive goes away, and React Native is
better for it.

### Why not a module library for Expo apps?

Half of Crosstive is one. A module is an ordinary React Native library, and you
can [install it without the framework](/getting-started/existing-app).

The other half needs the build, which
[reads the same spec](#the-spec-does-not-stop-at-the-module). An Expo config
plugin can add a permission too, but it is a second description, in JavaScript,
that the module's author keeps in step.

### Nitro already checks the contract. Why not use that?

For a library of your own in Swift and Kotlin, do. Both tools make the compiler
reject code that no longer fits. Crosstive's spec also covers the web, the error
codes, the permissions, and what a call does where a platform lacks it. Those
are the parts an app, rather than a library, runs into.

### Why Rust and not TypeScript?

As an app developer you never open it. For a module in Swift and Kotlin, a
TypeScript spec would serve nearly as well. Rust earns its place twice: it has
integer sizes, optional values, and typed errors in its ordinary syntax, and a
module written in Rust implements the spec itself, with no second definition.

Where a module does the work itself, as [`Kv`](/modules/kv) and
[`Crypto`](/modules/crypto) do, that is one implementation instead of three.

### Does a matching type mean the module is right?

No. Generated code stops a wrong shape, not a wrong value. That is what
[the conformance suite](/guides/testing) is for: it runs the same checks on iOS,
Android, Apple TV, and the web.

### Is it faster?

A call has no queue and no JSON to pass through, as in other modules for the New
Architecture. What Crosstive adds is the contract around the
call.

### What if the project stops?

Your app stays yours. Your screens are React Native components, your
routes are React Navigation screens, and your libraries are the ones everybody
uses. `ios/` and `android/` are Xcode and Gradle projects on your disk. The
modules and the router are MIT-licensed packages that stay on npm and can be
forked. You would replace them over time instead of starting again.

### Does one more framework split the community?

It would if libraries had to pick a side. Crosstive does not fork React Native
and asks nothing of a library, so one that works in a plain React Native app
[works here](/guides/libraries). The exception is a library that needs Expo's
runtime.

## Try it

[Create an app](/getting-started), or
[add one module](/getting-started/existing-app) to a React Native app you
already have. The second does not change how your app builds.
