---
title: Move a module from Expo Modules or Nitro
description: How an existing Swift and Kotlin module maps onto a Crosstive spec, and what does not carry over.
---

An Expo module or a Nitro module already has what a
[thin module](/guides/thin-module) needs: a Swift implementation and a Kotlin
implementation. Moving it means writing the API down once as a Rust trait and
fitting the existing code to the generated protocol and interface. The result
is an official module: it joins the
[Crosstive repository](https://github.com/hyodotdev/crosstive) by pull request
and publishes as `@crosstive/<name>`. To move an app instead, see
[Move an Expo app to Crosstive](/getting-started/from-expo).

## What changes

|                                       | Expo Modules                                   | Nitro Modules          | Crosstive                                          |
| ------------------------------------- | ---------------------------------------------- | ---------------------- | -------------------------------------------------- |
| The API is declared in                | Swift and Kotlin                               | A TypeScript interface | A Rust trait                                       |
| Generated from it                     | TypeScript types, from the Swift code on macOS | C++, Swift, and Kotlin | TypeScript, C++, Swift, and Kotlin                 |
| What the app's native project needs   | A config plugin                                | Set by hand            | Declared in the spec, applied by every build       |
| One implementation for both platforms | No                                             | In C++                 | In Rust, as a [thick module](/guides/thick-module) |

## Check that it fits first

Crosstive modules are functions, events, plain data, and
[native views](/concepts/rust-as-source). Before you start, look for what has no
equivalent:

- **Functions as arguments.** A member cannot take a callback. A callback
  that fires once becomes an `async fn`; one that fires many times becomes an
  event.
- **Objects with methods.** A member returns data: records, enums, lists,
  maps, bytes. It cannot return an object JavaScript then calls. Model it as
  an identifier the app passes back.
- **Untyped values.** There is no `any`. A map is `HashMap<String, T>` with
  one value type, and a value whose shape only the app knows is
  [`Json`](/concepts/rust-as-source#how-names-and-types-map).
- **Native build settings.** A module can
  [declare](/guides/thin-module#declare-what-the-app-must-provide) `Info.plist`
  keys, permissions, and what an SDK needs. Anything else a config plugin
  changes has no equivalent.

## Translate the API

Scaffold a thin module, then write one member per function.

```bash
bun run crosstive module new battery --kind platform
```

| Existing                                                     | In the spec                                             | In TypeScript after               |
| ------------------------------------------------------------ | ------------------------------------------------------- | --------------------------------- |
| A synchronous function                                       | `fn level(&self) -> f32;`                               | `Battery.level()`                 |
| A constant                                                   | `fn model(&self) -> String;`                            | `Battery.model()`                 |
| An async function or a `Promise`                             | `async fn refresh(&self) -> State;`                     | `await Battery.refresh()`         |
| An event name and a `sendEvent` call, or a listener callback | `#[crosstive::event] fn changed(&self) -> State;`       | `Battery.onChanged(listener)`     |
| An object type                                               | `#[crosstive::record] pub struct State { ... }`         | `interface State`                 |
| A string union                                               | `#[crosstive::enumeration] pub enum Mode { Low, Full }` | `'low' \| 'full'`                 |
| A rejected promise with a code                               | `Result<T, BatteryError>` and `#[crosstive::error]`     | `catch (error)` with `error.code` |
| A function only one platform has                             | `#[crosstive::platforms(ios)] fn idfv_ios(&self)`       | `Battery.idfvIOS()`               |

Names are `snake_case` in the spec and `camelCase` everywhere else. The full
type table is in
[How names and types map](/concepts/rust-as-source#how-names-and-types-map).

Run `bun run crosstive generate` and compare `types/index.d.ts` with the types
your module had. This is the moment to fix names: the spec is now the
only place they are written.

## Move the implementation

Copy each function body into the class that implements the generated
protocol (`BatterySpec` in Swift) and interface (`BatterySpec` in Kotlin).

| Was                      | Becomes, in Swift                                    | Becomes, in Kotlin                          |
| ------------------------ | ---------------------------------------------------- | ------------------------------------------- |
| A function body          | `func level() -> Float`                              | `override fun level(): Float`               |
| Resolving a promise      | `func refresh() async -> State`, returning the value | `override suspend fun refresh(): State`     |
| Rejecting with a code    | `throw BatteryError.unavailable`                     | `throw BatteryError.Unavailable()`          |
| Sending an event         | Yield to the `AsyncStream` the event member returns  | Emit to the `Flow` the event member returns |
| The React or app context | Not needed                                           | `Crosstive.applicationContext`              |

Two differences to plan for:

- **Synchronous members run on the JavaScript thread.** Code that had to be
  on the main thread must dispatch there itself, and a member that waits for
  it should be `async`.
- **An event starts with its first listener.** The stream or flow is
  requested when JavaScript subscribes and cancelled when the last listener
  leaves. Observers you registered at module start move into it.

## Move the native configuration

A config plugin that adds a permission or a usage description becomes one
attribute on the member that needs it:

```rust
#[crosstive::requires(
    ios = "NSFaceIDUsageDescription",
    android = "android.permission.USE_BIOMETRIC"
)]
async fn authenticate(&self, reason: String) -> Result<bool, DeviceError>;
```

The module names the key; the app supplies the text in `crosstive.json`.
Apps that keep their native projects by hand add both there, and `crosstive doctor`
tells them what is missing.

## Update the app

```ts
import { Battery } from "@crosstive/battery";

const subscription = Battery.onChanged((state) => {
  console.log(state.level);
});
subscription.remove();
```

- The module is a named export; there is no `requireNativeModule` or
  `createHybridObject` call.
- A listener is added through `on<Event>` and removed with the
  `Subscription` it returns.
- A failure is an instance of the generated error class with a typed `code`.

Crosstive needs the React Native New Architecture. An app still on the old
architecture has to move first; `npx crosstive doctor` reports
`rn/new-architecture-disabled`.
