---
title: The JS boundary and threads
description: How a call travels from JavaScript to a module, which thread runs it, and how errors and events come back.
---

On iOS and Android a Crosstive module is a C++ TurboModule on the React Native
New Architecture. JavaScript holds a native object and calls it through JSI;
no message is queued and nothing is serialized to JSON. The web has no JSI;
see [On the web](#on-the-web).

## The path of a call

```text
JavaScript  →  generated C++ (JSI)  →  the module's C functions  →  Rust, Swift, or Kotlin
```

The generated C++ converts arguments and checks them. A number outside its
integer type, a missing record field, or a value of the wrong type throws a
`TypeError` before the implementation runs.

## Which thread runs what

| Member                    | Runs on                                                                              | JavaScript sees                               |
| ------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------- |
| Synchronous (`fn`)        | The JavaScript thread                                                                | The return value, in the same call            |
| Asynchronous (`async fn`) | A background thread: a thread pool in Rust, a `Task` in Swift, a coroutine in Kotlin | A `Promise`                                   |
| Event                     | Wherever the implementation emits it                                                 | The listener, called on the JavaScript thread |

**A synchronous member blocks JavaScript until it returns.** That is what
makes `Kv.get` usable during render, and it is why slow work belongs in an
`async fn`. `Crypto.digest` is synchronous: hashing a large buffer pauses the
screen for as long as the hash takes.

**Async calls reach a Swift or Kotlin module in the order you made them.**
`Audio.startRecording(); Audio.stopRecording();` without `await` starts the
two in that order: each member runs up to its first wait before the next one
starts, on a thread that is not the JavaScript thread. This holds on Android
and on iOS and tvOS 18 or later; on earlier iOS and tvOS, and in a Rust
module, await a call before making one that depends on it.

## Errors

A member whose spec returns `Result` throws an instance of the module's error
class. Match on `code`, which is stable; the message is for people.

```ts
import { Kv, KvError } from "@crosstive/kv";

try {
  Kv.keys();
} catch (error) {
  if (error instanceof KvError && error.code === "unreadable") {
    Kv.clear();
  }
}
```

Two codes come from the framework, on the base class `CrosstiveError`:

- `unavailable`: the current platform does not implement the async member.
- `internal`: the implementation panicked or threw something its spec does
  not describe. The module keeps working, except after a panic on the web.

## Events

An event member becomes an `on…` method that returns a `Subscription`. The
implementation starts producing events when the first listener subscribes and
stops when the last one is removed.

```ts
import { Audio } from "@crosstive/audio";

const subscription = Audio.onPlaybackChanged((status) => {
  console.log(status.positionMs, status.playing);
});

subscription.remove();
```

## Reloads

A reload replaces the JavaScript and keeps the app's process. Its listeners end
with it, and a Swift or Kotlin module stops what only that JavaScript could
control: `Audio` ends a recording and releases every sound. On the web a reload
starts a new page, so nothing is left.

## Platform-only members

A member with an `IOS`, `TVOS`, `Android`, or `Web` suffix exists on that
platform only, and a few others are missing somewhere; a module's page lists
them. A call there never crashes the app:

| Member              | Where the platform lacks it             |
| ------------------- | --------------------------------------- |
| Returns a value     | Returns `null`, which its type includes |
| Returns nothing     | Does nothing                            |
| `on…` event         | Subscribes, and the listener never runs |
| Returns a `Promise` | Rejects with the code `unavailable`     |

```ts
import { Device } from "@crosstive/device";

const apiLevel = Device.sdkIntAndroid(); // number | null
if (apiLevel !== null && apiLevel < 31) {
  console.log("This phone runs Android 11 or older");
}
```

## On the web

The web runtime in the `crosstive` package calls each module in the page:

- **A Rust module runs as WebAssembly.** The runtime calls the same C functions
  the C++ glue calls on iOS and Android, with the same encoding, so values,
  `TypeError`s, error classes, and codes are the same.
- **A thin module's TypeScript is called directly.** The runtime checks its
  arguments and results with the rules native code uses. A result that does
  not fit the spec, or a throw that is not a module error, becomes `internal`.

The page has one thread, and every member runs on it:

- A synchronous member blocks the page until it returns.
- An `async fn` of a Rust module is polled once, so it must finish without
  waiting. A Rust member that sleeps or starts a thread fails on the web.
- A panic stops that one WebAssembly module: its later calls throw
  `internal`. Other modules keep working.
