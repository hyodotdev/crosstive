---
title: Diagnostics
description: Tells why the app crashed or froze for a user, how long it takes to start, and how much memory it uses, without any service. Implemented in Swift with MetricKit, in Kotlin, and in TypeScript on the web.
generated: api diagnostics
---

```bash
npx crosstive add diagnostics
```

```ts
import { Diagnostics } from "@crosstive/diagnostics";
import { Platform } from "react-native";

/** Sends what went wrong in earlier runs to your own server. */
export async function sendReports() {
  if (Platform.OS === "web" || Platform.isTV) return; // not there
  for (const report of await Diagnostics.reports()) {
    const { ok } = await fetch("https://example.com/reports", {
      method: "POST",
      body: JSON.stringify({ platform: Platform.OS, ...report }),
    });
    if (ok) await Diagnostics.remove([report.id]);
  }
}
```

The system already knows why an app ended. This module hands that knowledge to
your app and **sends nothing anywhere**: you choose where it goes, and what you
tell your users about it. For charts, alerts, and reports grouped by cause
without a server of your own, use
[FirebaseCrashlytics](/modules/firebase-crashlytics) or Sentry. Diagnostics works
beside them, because it also knows what they cannot see, such as an app that ran
out of memory.

## What went wrong

A report stays on the device until you `remove` it, so one that could not be sent
is there again at the next start. The newest 50 are kept.

| `kind`        | iOS                                     | Android                                                                      |
| ------------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| `crash`       | Yes                                     | Yes, on Android 10 and older only for errors in Kotlin, Java, and JavaScript |
| `hang`        | A freeze, with how long it took         | Android 11 and newer, when the system ended the app for it                   |
| `memory`      | iOS 27 and newer                        | Android 11 and newer, when the user was looking at the app                   |
| `slow-start`  | iOS 16 and newer, with how long it took | Android 11 and newer, when the app never came up                             |
| `resources`   | Too much processor time, with how much  | Android 11 and newer                                                         |
| `disk-writes` | Yes                                     | No                                                                           |

**When they come:** Android has all reports at the next start. iOS hands them over
within moments of a later start, so call `reports` when the app starts and again
when it comes back to the screen:

```tsx
import { useEffect } from "react";
import { AppState } from "react-native";

export function useReports(send: () => Promise<void>) {
  useEffect(() => {
    // A report that could not be sent waits for the next time.
    const sendQuietly = () => void send().catch(() => {});
    sendQuietly();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") sendQuietly();
    });
    return () => listener.remove();
  }, [send]);
}
```

iOS makes no reports in the simulator, and none for an app that ran under Xcode's
debugger. To see one, start a build on an iPhone from its Home Screen.

## Reading a stack

`message` says what happened, and `stack` where. A release build has addresses and
short names instead of your own names, so keep three files of each release:

| The stack has                    | Keep                                                                                            | Read it with                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `index.android.bundle:1:48213`   | The [source map](/modules/firebase-crashlytics#reading-the-javascript-frames) of the JavaScript | `npx metro-symbolicate index.android.bundle.map < stack.txt` |
| Short names of Kotlin and Java   | `mapping.txt`, if your app turns on R8                                                          | `retrace mapping.txt stack.txt`                              |
| Addresses in a library or in iOS | The library with its symbols, or the dSYM file                                                  | `ndk-stack` or `atos`                                        |

- **iOS** gives Apple's call stacks as JSON: each frame has the ID of its program and
  the place inside it, which `atos` takes.
- **Android** gives text: the stack of an exception, the thread that crashed in native
  code, or for a freeze what every thread did. The main thread comes first there.

## How long a start takes

```tsx
import { Diagnostics } from "@crosstive/diagnostics";
import { useEffect } from "react";

/** Call it in the screen that has loaded what the user came for. */
export function useReady(isLoaded: boolean) {
  useEffect(() => {
    if (!isLoaded) return;
    Diagnostics.markReady();
    const { firstScreenMs, readyMs } = Diagnostics.startup();
    console.log(`First screen: ${firstScreenMs} ms, ready: ${readyMs} ms`);
  }, [isLoaded]);
}
```

Both times count from the moment the user opened the app or the page. They are `null`
when the app started without a screen, such as for a notification. Measure a release
build: a development build loads its JavaScript over the network. On Android,
`markReady` also tells the system, so the Play Console shows the same time.

## How much memory the app uses

```ts
import { Diagnostics } from "@crosstive/diagnostics";
import { Platform } from "react-native";

/** Whether to keep fewer pictures in memory. */
export async function isMemoryShort() {
  if (Platform.OS === "web") return false;
  const { availableBytes } = await Diagnostics.memory();
  return availableBytes !== null && availableBytes < 200 * 1024 * 1024;
}
```

On iOS, `availableBytes` is what is left until the system ends the app. Android does
not tell a limit for one app: there it is what the whole device has left before it
starts to end apps.
