---
title: ScreenOrientation
description: Reads which way the screen is turned, locks it to portrait or landscape, and reports each turn, implemented in Swift, Kotlin, and on the web with the Screen Orientation API.
generated: api screen-orientation
---

```bash
npx crosstive add screen-orientation
```

```ts
import { ScreenOrientation } from "@crosstive/screen-orientation";

await ScreenOrientation.orientation(); // "portrait", "landscape-left", ...
await ScreenOrientation.lock("any-landscape"); // turns the screen and keeps it on its side
await ScreenOrientation.unlock(); // turns with the device again, as crosstive.json allows
```

## Setup

On iOS a lock can only narrow the orientations the app allows, and the app
allows what `crosstive.json` sets:

```json
{
  "orientation": "default"
}
```

| `orientation`     | iPhone allows                | A lock to landscape on an iPhone |
| ----------------- | ---------------------------- | -------------------------------- |
| unset, `portrait` | portrait                     | `unavailable`                    |
| `landscape`       | both landscapes              | works; portrait is `unavailable` |
| `default`         | portrait and both landscapes | works                            |

An iPhone never turns upside down in a React Native app, so `portrait-down` is
`unavailable` there.

An iPad allows all four ways, but ignores locks while it can show the app
beside others. Up to iPadOS 18 without Stage Manager, an app that gives up
Split View locks as an iPhone does:

```json
{
  "orientation": "default",
  "ios": {
    "infoPlist": {
      "UIRequiresFullScreen": true
    }
  }
}
```

With Stage Manager, and from iPadOS 26 on, an iPad shows apps in windows. With
this key a lock then gives your app the other shape, but iPadOS does not turn
the window for the user, and Apple plans to ignore the key. Lay out iPad screens
for both shapes, and do not count on a lock there.

Android needs nothing: a lock overrides `orientation`, and `unlock` gives each
screen back the orientation it had. The web needs nothing either; see
[Platform notes](#platform-notes) for where a browser locks.

## Locks

`lock` turns the screen into the lock when it is not there yet, and keeps it
there until `unlock` or another `lock`. `currentLock()` returns the lock in
effect, or `null`. A reload of the JavaScript unlocks.

| Lock              | Allows                                          |
| ----------------- | ----------------------------------------------- |
| `portrait`        | upright                                         |
| `portrait-down`   | upside down                                     |
| `any-portrait`    | upright or upside down                          |
| `landscape-left`  | on its side, the top of the device to the left  |
| `landscape-right` | on its side, the top of the device to the right |
| `any-landscape`   | either side                                     |
| `all-but-down`    | every way but upside down                       |
| `all`             | every way                                       |

`orientation()` and `onChanged` use the same names for the way the screen is
turned now. A lock that allows several ways follows the device among them,
and on Android also the user's auto-rotate setting: with auto-rotate off,
`any-landscape` stays on one side.

## Asking first

`supports(lock)` answers whether `lock` would accept that lock now, with the
same checks and without changing anything. It is `false` while the app is not
on screen and wherever `lock` would reject with `unavailable`. Use it to offer
a control only where it works:

```tsx
import { ScreenOrientation } from "@crosstive/screen-orientation";
import { useEffect, useState } from "react";
import { Button, Platform } from "react-native";

export function FullScreenButton({ onPress }: { onPress: () => void }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (Platform.isTV) return;
    ScreenOrientation.supports("any-landscape").then(setAvailable);
  }, []);
  return available ? <Button title="Full screen" onPress={onPress} /> : null;
}
```

A browser decides only when asked: on the web `supports` is `true` for a page
in full screen with the Screen Orientation API, and a desktop browser can
still reject the `lock` that follows.

## A video player in landscape

The screen turns to landscape while the player is mounted, and back when it
unmounts. The module ships no hook; this one locks for the component that
calls it.

```tsx
import {
  ScreenOrientation,
  ScreenOrientationError,
  type OrientationLock,
} from "@crosstive/screen-orientation";
import { useEffect } from "react";
import { Platform } from "react-native";

export function useOrientationLock(lock: OrientationLock) {
  useEffect(() => {
    if (Platform.isTV) return; // a television does not turn
    ScreenOrientation.lock(lock).catch((error) => {
      if (!(error instanceof ScreenOrientationError)) throw error;
      // `unavailable`: an iPad beside other apps, a browser outside full
      // screen, or a lock crosstive.json does not allow. The screen keeps
      // turning with the device, so the layout must handle both shapes.
      // `busy`: the app left the screen before the effect ran.
      console.warn("Orientation stays free:", error.code);
    });
    return () => {
      ScreenOrientation.unlock();
    };
  }, [lock]);
}
```

```tsx
import { useWindowDimensions, View } from "react-native";

export function PlayerScreen() {
  useOrientationLock("any-landscape");
  const { width, height } = useWindowDimensions();
  return <View style={{ width, height, backgroundColor: "black" }} />;
}
```

Size the layout with `useWindowDimensions`, which changes when the screen
turns. Two mounted screens that lock share one lock: the last `lock` wins,
and the first `unlock` frees the screen for both.

## Following the orientation

`onChanged` reports each turn of the screen, including a turn by 180 degrees
and one that a `lock` causes. A device lying flat, or a turn the lock does not
allow, reports nothing, because the screen does not turn.

```tsx
import {
  ScreenOrientation,
  type Orientation,
} from "@crosstive/screen-orientation";
import { useEffect, useState } from "react";
import { Platform, Text } from "react-native";

export function OrientationLabel() {
  const [orientation, setOrientation] = useState<Orientation | null>(null);

  useEffect(() => {
    if (Platform.isTV) return;
    ScreenOrientation.orientation().then(setOrientation);
    const subscription = ScreenOrientation.onChanged((change) =>
      setOrientation(change.orientation),
    );
    return () => subscription.remove();
  }, []);

  return <Text>{orientation ?? "–"}</Text>;
}
```

The module watches the system only while a listener is subscribed.

## Errors

| `code`        | When                                                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `busy`        | `lock` while the app is not on screen, as in the background; on the web, while the page is hidden.                                                                                                                        |
| `unavailable` | `lock` that the app's settings or the device do not allow: a way `crosstive.json` leaves out on iOS, an iPad or Android window beside other apps, a large Android screen that ignores locks, or a browser without a lock. |
| `failed`      | iOS or the browser refused the lock for another reason; `message` says what it reported.                                                                                                                                  |

A refused `lock` leaves the lock that was in effect. `unlock`,
`orientation`, `currentLock`, and `supports` never fail for these reasons.

## Platform notes

- **Apple TV** has no orientation: every call rejects with `unavailable`.
- **"Left" and "right" name the side of the device's top.** iOS names a
  landscape interface by the opposite side; the module translates, so
  `landscape-left` is `UIInterfaceOrientation.landscapeRight` and Android's
  `ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE` on a phone.
- **iOS 16 and later** turn the screen at once and `lock` resolves when it has
  turned, or after two seconds. **iOS 15** has no request to turn the screen:
  the lock holds at once, but a screen turned a way the lock leaves out may
  stay so until the user turns the device into a way it allows.
- **iOS:** a screen presented over the app with its own orientations, such as
  React Native's `Modal` with `supportedOrientations`, decides while it is
  shown. When it allows none of the lock's ways, the lock gives way to it
  instead of stopping the app, and holds again when it closes.
- **Android** turns the screen after the request, and `lock` resolves when it has
  turned, or after one second.
- **Android** sets the requested orientation of every screen of the app,
  including ones that open later, and gives each back the orientation it had
  on `unlock`. Android has no value for three ways: `all-but-down` is the
  user's setting, which leaves out upside down on phones but may allow it on a
  tablet.
- **Android 16** ignores locks on screens at least 600 dp wide, such as
  tablets and unfolded foldables, for an app that targets Android 16 or later;
  `lock` rejects with `unavailable` there. Games are exempt, and an app that
  targets exactly Android 16 may opt out with the
  `android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY` property.
  Split screen and windows also ignore locks.
- **On the web** a lock needs a phone or tablet browser with the page in full
  screen (`element.requestFullscreen()`); a desktop browser, Safari on iPhone,
  and a page outside full screen reject with `unavailable`. Leaving full
  screen drops the lock, and `currentLock()` returns `null` again. The web has
  no lock for `all-but-down`. Without the Screen Orientation API the module
  reads portrait or landscape from the window's shape.
