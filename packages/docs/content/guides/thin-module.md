---
title: Write a thin module
description: Build a module in Swift, Kotlin, and TypeScript from a short Rust spec.
---

Every Crosstive module lives in the
[Crosstive repository](https://github.com/hyodotdev/crosstive) and arrives by
pull request, so this guide works in a clone of it. Pick a module from the
planned catalog in `modules/README.md`, or open an issue first.

A thin module wraps a platform API. You declare its API once as a Rust trait
and implement it in Swift and Kotlin, and in TypeScript for the web. You do
not need to know Rust beyond the few lines below.

This guide builds `Region`, a module that reports the user's languages and
time zone.

## What you need

- [Bun](https://bun.sh), and Rust installed with [rustup](https://rustup.rs):
  the repository builds its own `crosstive` command. Each tool's version is
  in `CONTRIBUTING.md`.
- Xcode with CocoaPods, and Android Studio.

```bash
git clone https://github.com/hyodotdev/crosstive.git
cd crosstive
bun install
```

Run every command below from this directory. `bun run crosstive` is the
command from the code you cloned, where an app types `npx crosstive`.

## Scaffold

```bash
bun run crosstive module new region --kind platform
```

It writes `modules/region/` with one working member wired through every layer:

| Path                                                                                                   | Holds                                                    | Written by           |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | -------------------- |
| `spec/src/lib.rs`                                                                                      | The API                                                  | You                  |
| `ios/RegionModule.swift`                                                                               | The Swift implementation                                 | You                  |
| `android/RegionModule.kt`                                                                              | The Kotlin implementation                                | You                  |
| `web/index.ts`                                                                                         | The TypeScript implementation for the web                | You                  |
| `package.json`, `README.md`, `AGENTS.md`                                                               | Package metadata and notes                               | You                  |
| `crosstive-module.json`                                                                                | The module's status, and what its SDK needs from the app | You                  |
| `src/`, `types/`, `generated/`, `spec.ir.json`, the podspec, `Package.swift`, `react-native.config.js` | Bindings and build files                                 | `crosstive generate` |

It also writes `packages/conformance/suites/region.json`, the module's
behavior as data; see [Test a module](/guides/testing).

The scaffold names the npm package `@crosstive/region`, the scope every
module publishes under.

## Write the spec

The spec is one trait and the types it names. Each `///` comment becomes the
documentation in TypeScript, Swift, and Kotlin.

```rust
/// The languages and time zone the user chose in the system settings.
#[crosstive::module(name = "Region", kind = "platform")]
pub trait Region {
    /// Languages the user prefers, as BCP 47 tags, most preferred first.
    fn languages(&self) -> Vec<String>;

    /// The time zone the device is set to.
    fn time_zone(&self) -> TimeZoneInfo;

    /// Emits when the device moves to another time zone.
    #[crosstive::event]
    fn time_zone_changed(&self) -> TimeZoneInfo;
}

/// A time zone and its current distance from UTC.
#[crosstive::record]
pub struct TimeZoneInfo {
    /// IANA identifier, such as `Asia/Seoul`.
    pub identifier: String,
    /// Seconds ahead of UTC right now; negative when behind.
    pub offset_seconds: i32,
}
```

The Rust you need:

- A member is `fn name(&self, argument: Type) -> ReturnType;`. Names are
  `snake_case`; the generator turns them into `camelCase`.
- `async fn` makes the member return a `Promise`.
- `Result<T, MyError>` makes it able to fail with an error you declare with
  `#[crosstive::error]`.
- Parameters at the end that are an `Option`, or a record named `options` with
  only `Option` fields, may be left out in TypeScript. Put what is required
  first.
- `#[crosstive::event]` makes it an event whose return type is the payload.
- The types you can use are in
  [How names and types map](/concepts/rust-as-source#how-names-and-types-map).

A spec holds declarations only. A function body, an `impl` block, or a generic
parameter is an error.

## Generate

```bash
bun run crosstive generate
```

It checks the spec, reports each problem with its file and line, and writes
the bindings. Run it again after every spec change. The TypeScript an app will
see is now in `types/index.d.ts`:

```ts
export interface RegionModule {
  languages(): string[];
  timeZone(): TimeZoneInfo;
  onTimeZoneChanged(listener: (event: TimeZoneInfo) => void): Subscription;
}
```

Review the API here, before any implementation exists: open the spec as a
draft pull request and wait for its approval. Changing an API later is a
change for every app that uses the module.

## Implement it in Swift

`generate` wrote a protocol, `RegionSpec`, in `generated/ios/Region.swift`.
Implement it in a class named `RegionModule`:

```swift
import Foundation

/// The Swift implementation of the Region module.
final class RegionModule: RegionSpec {
    init() {}

    func languages() -> [String] { Locale.preferredLanguages }

    func timeZone() -> TimeZoneInfo {
        let zone = TimeZone.current
        return TimeZoneInfo(identifier: zone.identifier, offsetSeconds: Int32(zone.secondsFromGMT()))
    }

    func timeZoneChanged() -> AsyncStream<TimeZoneInfo> {
        AsyncStream { continuation in
            let observer = NotificationCenter.default.addObserver(
                forName: .NSSystemTimeZoneDidChange, object: nil, queue: nil
            ) { [weak self] _ in
                if let self { continuation.yield(self.timeZone()) }
            }
            continuation.onTermination = { _ in
                NotificationCenter.default.removeObserver(observer)
            }
        }
    }
}
```

- `init()` runs the first time JavaScript uses the module.
- An event returns an `AsyncStream`. It is requested when the first listener
  subscribes and ends when the last one leaves; stop the source in
  `onTermination`.
- A member the spec declares with `Result` is `throws(YourError)`; an
  `async fn` is `async`.

## Implement it in Kotlin

The interface is `RegionSpec` in `generated/android/kotlin/Region.kt`.
Implement it in a class named `RegionModule` with a constructor that takes no
arguments:

```kotlin
package io.github.hyodotdev.crosstive.region

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.LocaleList
import io.github.hyodotdev.crosstive.Crosstive
import java.util.TimeZone
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow

/** The Kotlin implementation of the Region module. */
class RegionModule : RegionSpec {
    override fun languages(): List<String> = LocaleList.getDefault().toLanguageTags().split(",")

    override fun timeZone(): TimeZoneInfo {
        val zone = TimeZone.getDefault()
        return TimeZoneInfo(
            identifier = zone.id,
            offsetSeconds = zone.getOffset(System.currentTimeMillis()) / 1000,
        )
    }

    override fun timeZoneChanged(): Flow<TimeZoneInfo> = callbackFlow {
        val context = Crosstive.applicationContext
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                trySend(timeZone())
            }
        }
        context.registerReceiver(receiver, IntentFilter(Intent.ACTION_TIMEZONE_CHANGED))
        awaitClose { context.unregisterReceiver(receiver) }
    }
}
```

- `Crosstive.applicationContext` is the app's `Context`.
- An event returns a `Flow`. It is collected while a listener is subscribed
  and cancelled when the last one leaves.
- An `async fn` is a `suspend fun`; an error is thrown as the generated
  exception class.

A synchronous member runs on the JavaScript thread on every platform, so keep
it short. Async members of a module start in the order JavaScript called
them, each up to its first suspension, so move long work off with
`withContext(Dispatchers.IO)` or a detached `Task`.
[The JS boundary and threads](/concepts/js-boundary-and-threads) has the
details.

## Stop when JavaScript does

The app keeps one instance of the Swift and the Kotlin class, and a reload
replaces the JavaScript around it. A module that leaves something running, such
as a recording, stops it in `javaScriptStopped()`, which the runtime calls when
that JavaScript is gone:

```swift
func javaScriptStopped() {
    recorder?.stop()
}
```

```kotlin
override fun javaScriptStopped() {
    recorder?.stop()
}
```

`Region` has nothing to stop: its event ends with its last listener, and a
reload removes them all. A web module needs no such function, because a reload
starts a new page.

## Implement it for the web

`web/index.ts` exports one function per member, named as JavaScript calls it.
An event is an `on…` function that takes the listener and returns an object
with `remove()`:

```ts
// The Region module on the web.

import type { TimeZoneInfo } from "../src";

export function languages(): string[] {
  return [...navigator.languages];
}

export function timeZone(): TimeZoneInfo {
  return {
    identifier: Intl.DateTimeFormat().resolvedOptions().timeZone,
    offsetSeconds: -new Date().getTimezoneOffset() * 60,
  };
}

/** Browsers report no time zone change, so compare when the page shows again. */
export function onTimeZoneChanged(listener: (event: TimeZoneInfo) => void): {
  remove(): void;
} {
  let last = timeZone().identifier;
  const check = () => {
    const zone = timeZone();
    if (zone.identifier !== last) {
      last = zone.identifier;
      listener(zone);
    }
  };
  document.addEventListener("visibilitychange", check);
  return {
    remove: () => document.removeEventListener("visibilitychange", check),
  };
}
```

- The generated glue type-checks this file against the module's interface, so
  a missing member or a wrong signature fails to compile.
- The runtime checks arguments and results with the rules native code uses.
  A throw that is not a module error reaches JavaScript as `internal`.
- To fail with an error the spec declares, throw
  `moduleError(module, errorName, code, fields)` from `crosstive/src/web`.
- To read what the browser reports only asynchronously, export
  `async function start()`. The app loads after it resolves.
- A member the browser cannot provide is narrowed in the spec, such as
  `#[crosstive::platforms(android, ios)]`. The file leaves it out, and
  [its callers get `null`](#platform-only-members).

## Declare what the app must provide

A member that needs a permission says so in the spec:

```rust
#[crosstive::requires(
    ios = "NSFaceIDUsageDescription",
    android = "android.permission.USE_BIOMETRIC"
)]
async fn authenticate(&self, reason: String) -> Result<bool, DeviceError>;
```

The iOS value is an `Info.plist` key whose text the app supplies; the Android
value is a permission. Every `crosstive build` applies both in the app, and
`crosstive doctor` reports one that is missing.

What an SDK needs goes in `crosstive-module.json`: its Swift packages, URL
schemes, and Maven repositories, and the names of the keys the app sets. Its
Gradle dependencies go in `android/dependencies.gradle`. The
[module rules](https://github.com/hyodotdev/crosstive/blob/main/knowledge/internal/04-modules.md)
list every field.

## Platform-only members

A member only one platform has carries the platform in its name and an
attribute:

```rust
/// Android API level, such as `34`.
#[crosstive::platforms(android)]
fn sdk_int_android(&self) -> u32;
```

It becomes `sdkIntAndroid` in TypeScript and is implemented in Kotlin only.
On iOS and the web it returns `null`, which is part of its TypeScript type. An
event there never fires, and an async member rejects with the code
`unavailable`.

## Try it in an app

`apps/example` runs every module from its source. Link the new one and render
the native projects again:

```bash
cd apps/example
bun add @crosstive/region@link:../../modules/region
bun run native
npx react-native run-ios
npx react-native run-android
```

Then call it from `App.tsx`:

```ts
import { Region } from "@crosstive/region";

Region.languages(); // ["en-US", "ko-KR"]
Region.timeZone(); // { identifier: "Asia/Seoul", offsetSeconds: 32400 }

const subscription = Region.onTimeZoneChanged((zone) => {
  console.log(zone.identifier);
});
subscription.remove();
```

A module is native code, so rebuild the app after each change to it.

## Finish

1. Describe the behavior in `packages/conformance/suites/region.json`, one
   step per member at least.
2. Replace the placeholder text in `README.md` and `AGENTS.md`.
3. Set `"status": "implemented"` in `crosstive-module.json`.
4. Run `bun run crosstive doctor`. It reports a spec that does not parse and
   generated files that no longer match it.

Next: [Test a module](/guides/testing), then mark the pull request ready for
review.
