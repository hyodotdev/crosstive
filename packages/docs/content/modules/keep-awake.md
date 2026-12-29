---
title: KeepAwake
description: Keeps the screen from dimming and locking while the app needs it, implemented in Swift and Kotlin, and in TypeScript on the web with the Screen Wake Lock API.
generated: api keep-awake
---

```bash
npx crosstive add keep-awake
```

```ts
import { KeepAwake } from "@crosstive/keep-awake";

await KeepAwake.activate("video"); // the screen stays on
await KeepAwake.deactivate("video"); // it dims and locks as the user set it again
```

## Setup

Nothing. No platform asks the user, and Android needs no permission.

## Tags

The screen stays on while at least one tag is active. Give each part of the
app its own tag, so a screen that closes does not turn off the screen another
one still keeps on.

- `activate` with a tag that is active already does nothing more; one
  `deactivate` ends it.
- `deactivate` with a tag that is not active does nothing.
- `activeTags()` returns the active tags in the order they were activated.

The tags stay active while the app is in the background, and keep the screen
on again when it returns. A reload of the JavaScript deactivates every tag.

## A hook for a screen

The module ships no hook; this one keeps the screen on while the component
that calls it is mounted. Each component gets its own tag from `useId`.

```tsx
import { KeepAwake, KeepAwakeError } from "@crosstive/keep-awake";
import { useEffect, useId } from "react";

export function useKeepAwake(tag?: string) {
  const id = useId();
  const key = tag ?? id;
  useEffect(() => {
    KeepAwake.activate(key).catch((error) => {
      // Only a browser refuses, and the screen then dims as usual.
      if (error instanceof KeepAwakeError) {
        console.warn("The screen may turn off:", error.code);
      } else {
        console.error(error);
      }
    });
    return () => {
      KeepAwake.deactivate(key);
    };
  }, [key]);
}
```

```tsx
import { Text } from "react-native";

export function RecipeStep({ text }: { text: string }) {
  useKeepAwake(); // the screen stays on while the step is shown
  return <Text>{text}</Text>;
}
```

## Errors

| `code`        | When                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `unavailable` | On the web only: the browser has no Screen Wake Lock API, or refused because the device saves power or a permissions policy forbids it. |
| `busy`        | On the web only: the user does not see the page                                                                                         |

A refused `activate` leaves its tag inactive. iOS, Android, and Apple TV
never reject.

## Platform notes

- **iOS and Apple TV** turn off the idle timer of the app
  (`UIApplication.isIdleTimerDisabled`), which also stops the Apple TV screen
  saver. The module turns the idle timer off on each change while a tag is
  active and back on when the last tag ends; while no tag is active it does
  not touch it.
- **Android** sets the keep-screen-on flag of the window of each activity the
  app shows while a tag is active, including activities that open later. A
  call while the app is in the background takes effect when an activity
  starts. A window that had the flag before keeps it after the last tag ends.
- **On the web** the module holds a screen wake lock, which needs a page
  served over HTTPS or from `localhost`. The browser releases the lock when
  the page is hidden; the module takes it again when the page shows while a
  tag is active. A browser may also release it on low battery; the next
  `activate` takes it again.
