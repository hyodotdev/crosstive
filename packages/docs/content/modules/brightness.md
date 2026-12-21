---
title: Brightness
description: Reads and sets the screen's brightness while the app is in front, implemented in Swift and Kotlin, with no permission.
generated: api brightness
---

```bash
npx crosstive add brightness
```

```ts
import { Brightness } from "@crosstive/brightness";

const level = await Brightness.brightness(); // from 0 to 1
await Brightness.setBrightness(1); // full brightness, as for a barcode
await Brightness.restore(); // the user's brightness again
```

## Setup

Nothing. The module never changes the system's brightness setting, so iOS
asks nothing and Android needs no permission.

## What the calls do

- **`brightness()`** is the brightness of the screen now, from `0` to `1`.
- **`setBrightness(value)`** sets it. A value below `0` becomes `0`, a value
  above `1` becomes `1`, and `NaN` changes nothing.
- **`restore()`** gives the screen back the user's brightness, the one it had
  before the first `setBrightness`. With nothing set it does nothing, and it
  never fails.
- **`onChanged(listener)`** calls the listener with `{ brightness }` each time
  the screen's brightness changes.

The brightness you set belongs to the app. While the app is not in front, the
screen has the user's brightness; when the app comes back, the module sets
yours again, until `restore`. A reload of the JavaScript restores.

## Full brightness for a barcode

The screen is at full brightness while the component is mounted, and returns
to the user's brightness when it unmounts.

```tsx
import { Brightness, BrightnessError } from "@crosstive/brightness";
import { useEffect } from "react";
import { Image, Platform } from "react-native";

export function BoardingPass({ barcode }: { barcode: string }) {
  useEffect(() => {
    // Apple TV and the web have no brightness to set.
    if (Platform.OS === "web" || Platform.isTV) return;
    Brightness.setBrightness(1).catch((error) => {
      // `busy`: the app left the screen before the effect ran.
      if (!(error instanceof BrightnessError)) throw error;
    });
    return () => {
      Brightness.restore();
    };
  }, []);

  return (
    <Image source={{ uri: barcode }} style={{ width: 300, height: 300 }} />
  );
}
```

Two screens that set the brightness share it: the last `setBrightness` wins,
and one `restore` gives the user's brightness back for both.

## Following changes

`onChanged` reports a new brightness whoever changed it: the user in Control
Center or the quick settings, auto-brightness, your own `setBrightness` and
`restore`, and the app leaving or returning while a value is set. A value
equal to the last one reported is not reported again.

```tsx
import { Brightness } from "@crosstive/brightness";
import { useEffect, useState } from "react";
import { Platform, Text } from "react-native";

export function BrightnessLabel() {
  const [level, setLevel] = useState<number | null>(null);

  useEffect(() => {
    if (Platform.OS === "web" || Platform.isTV) return;
    Brightness.brightness().then(setLevel, () => {}); // `busy` in the background
    const subscription = Brightness.onChanged(({ brightness }) =>
      setLevel(brightness),
    );
    return () => subscription.remove();
  }, []);

  return <Text>{level === null ? "–" : `${Math.round(level * 100)}%`}</Text>;
}
```

The module watches the system only while a listener is subscribed.

## Errors

| `code`        | When                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| `busy`        | `brightness` or `setBrightness` while the app is not on screen, as in the background.         |
| `unavailable` | Any call on the web or Apple TV, which have no implementation; `onChanged` never fires there. |

## Platform notes

- **iOS** sets the brightness of the screen the app shows on. iOS itself
  would keep an app's brightness after the app leaves, until the device
  locks; the module gives the user's brightness back as soon as the app is
  no longer active (the app switcher, Control Center, a call, the lock) and
  sets yours again when it is active. A `setBrightness` while the app is
  inactive, as under Control Center, takes effect when it is active again.
- **iOS** keeps auto-brightness running, so the value can drift from the one
  you set as the light around the device changes; `brightness()` reads what
  the screen has now, and `onChanged` reports the change.
- **Android** sets the brightness of the app's window, not the system's. It
  applies to every screen of the app while set, including ones that open
  later, and pauses auto-brightness for those windows. A window that had its
  own brightness before gets that back on `restore`.
- **Android** reads the user's brightness from the system setting when the
  app has set none. With auto-brightness on, or on a device whose maker uses
  another range, that value is approximate; after `setBrightness` it is
  exactly the value you set. A change to the system setting while the app's
  own brightness holds does not change the screen, so `onChanged` stays
  quiet until the app leaves or calls `restore`.
