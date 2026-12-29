---
title: ScreenCapture
description: Keeps sensitive screens out of screenshots, recordings, and the app switcher, reports screenshots and recordings, and draws a view of the app into a picture, implemented in Swift and Kotlin.
generated: api screen-capture
---

```bash
npx crosstive add screen-capture
```

```ts
import { ScreenCapture } from "@crosstive/screen-capture";

await ScreenCapture.prevent("card"); // the screen stays out of captures
await ScreenCapture.allow("card"); // captures show it again
const recorded = await ScreenCapture.isRecording(); // true while recorded or mirrored
const picture = await ScreenCapture.capture({ view: "receipt" }); // a view as a file
```

## Setup

Nothing to set and nothing to ask the user. On Android the module adds two
permissions that Android grants at install:
`android.permission.DETECT_SCREEN_CAPTURE` and
`android.permission.DETECT_SCREEN_RECORDING`. On iOS the screen that covers
the app is its launch screen, which `splash` in `crosstive.json` sets.

## What `prevent` guarantees

Android can keep a window out of every capture. iOS has no public way to keep
content out of a screenshot, so the module covers the app where iOS lets it
and reports the rest.

| Capture                             | Android                                  | iOS                                                                  |
| ----------------------------------- | ---------------------------------------- | -------------------------------------------------------------------- |
| Screenshot                          | Blocked; Android says it cannot take one | **Not blocked.** `onScreenshotTaken` reports it after it is taken    |
| Screen recording, AirPlay, a mirror | The app's windows are black in it        | The app shows its launch screen while it runs, on the device as well |
| Casting to another display          | The app's windows are black              | As a recording                                                       |
| App switcher                        | The app's picture is blank               | The app shows its launch screen while it is not active               |

On iOS the cover also shows whenever the app is not active while a tag is
prevented: under Control Center, during a call, and behind a Face ID prompt.

The screen is protected while at least one tag is prevented. Give each part of
the app its own tag, so a screen that closes does not end the protection
another one still needs.

- `prevent` with a tag that is prevented already does nothing more; one
  `allow` ends it.
- `allow` with a tag that is not prevented does nothing.
- `preventedTags()` returns the tags in the order they were prevented.

Tags hold while the app is in the background and protect the screens that
open later. A reload of the JavaScript allows every tag.

## Protecting a payment screen

The screen is out of captures while the component is mounted. The module
ships no hook; this one prevents for the component that calls it, with its
own tag from `useId`.

```tsx
import { ScreenCapture } from "@crosstive/screen-capture";
import { useEffect, useId } from "react";
import { Platform } from "react-native";

export function usePreventScreenCapture() {
  const tag = useId();
  useEffect(() => {
    // The web and Apple TV have no implementation.
    if (Platform.OS === "web" || Platform.isTV) return;
    ScreenCapture.prevent(tag);
    return () => {
      ScreenCapture.allow(tag);
    };
  }, [tag]);
}
```

```tsx
import { Text, TextInput, View } from "react-native";

export function CardForm() {
  usePreventScreenCapture();
  return (
    <View>
      <Text>Card number</Text>
      <TextInput keyboardType="number-pad" autoComplete="cc-number" />
    </View>
  );
}
```

## Reacting to a screenshot

`onScreenshotTaken` calls the listener with `{ takenAt }`, the time in
milliseconds since 1970, after the user took a screenshot of the app. It
cannot stop it.

```tsx
import { ScreenCapture } from "@crosstive/screen-capture";
import { useEffect } from "react";
import { Alert, Platform } from "react-native";

export function useScreenshotNotice() {
  useEffect(() => {
    if (Platform.OS === "web" || Platform.isTV) return;
    const subscription = ScreenCapture.onScreenshotTaken(() => {
      Alert.alert(
        "Screenshot taken",
        "It holds your account number. Keep it private.",
      );
    });
    return () => subscription.remove();
  }, []);
}
```

## Hiding fields while the screen is recorded

`isRecording()` answers whether the screen is recorded or mirrored now, and
`onRecordingChanged` reports `{ recording }` when that starts or stops. Use
them to hide one field instead of the whole screen.

```tsx
import { ScreenCapture } from "@crosstive/screen-capture";
import { useEffect, useState } from "react";
import { Platform, Text } from "react-native";

export function useRecording() {
  const [recording, setRecording] = useState(false);
  useEffect(() => {
    if (Platform.OS === "web" || Platform.isTV) return;
    ScreenCapture.isRecording().then(setRecording);
    const subscription = ScreenCapture.onRecordingChanged((change) =>
      setRecording(change.recording),
    );
    return () => subscription.remove();
  }, []);
  return recording;
}

export function Balance({ amount }: { amount: string }) {
  const recording = useRecording();
  return <Text>{recording ? "••••" : amount}</Text>;
}
```

The module watches screenshots only while a listener is subscribed.

## Turning a view into a picture

`capture()` draws a view of the app into a PNG or JPEG file: a receipt to
share, a score card, a drawing. Give the view a `nativeID`, and pass the same
name:

```tsx
import { ScreenCapture } from "@crosstive/screen-capture";
import { Sharing } from "@crosstive/sharing";
import { Button, Text, View } from "react-native";

export function Receipt({ total }: { total: string }) {
  const share = async () => {
    const { uri } = await ScreenCapture.capture({ view: "receipt" });
    await Sharing.share({ files: [uri] });
  };
  return (
    <View>
      <View
        nativeID="receipt"
        style={{ backgroundColor: "white", padding: 24 }}
      >
        <Text>Thank you for your order</Text>
        <Text>{total}</Text>
      </View>
      <Button title="Share" onPress={share} />
    </View>
  );
}
```

`Sharing` is its own module: `npx crosstive add sharing`.

| Option    | Meaning                                                             |
| --------- | ------------------------------------------------------------------- |
| `view`    | The `nativeID` of the view. Without it, the whole window of the app |
| `format`  | `png` (the default) keeps transparency; `jpeg` is smaller, on white |
| `quality` | Of a JPEG, from `0` to `1`. `0.9` unless set                        |

- **The size** is the view's size in the screen's pixels, so a view 300 wide on
  a 3x screen makes a picture 900 wide. The answer has `width` and `height`.
- **A long list**: name the content inside of a `ScrollView`, not the
  `ScrollView`, to draw what is scrolled away too. A `FlatList` draws only the
  rows it has mounted.
- **Left blank**: what the system draws outside of the app's own drawing, such
  as a video, a map, a web page, or the camera. The status bar and the
  keyboard are not in the picture.
- **The file** is in the cache directory, which the system may empty. Copy it
  to keep it, or save it to the photos with
  [MediaLibrary](/modules/media-library).
- `prevent` keeps others from capturing the screen; it does not stop the app's
  own `capture`.

## Errors

`prevent`, `allow`, `preventedTags`, and `isRecording` never reject on iOS and
Android. `capture` rejects with:

| Code        | When                                                              |
| ----------- | ----------------------------------------------------------------- |
| `not-found` | No view on the screen has this `nativeID`                         |
| `busy`      | The app is not on screen                                          |
| `failed`    | The view has no size, does not fit in memory, or the disk is full |

On the web and Apple TV every call rejects with `unavailable`, and
the events never fire.

## Platform notes

- **Android** sets `LayoutParams.FLAG_SECURE` on the window of every screen of the app
  while a tag is prevented, including screens that open later, and clears it
  only on windows it set it on, so a flag the app set itself stays. A React
  Native `Modal` copies the flag when it opens: open it after `prevent`.
- **Android 14** and later report screenshots taken with the device's buttons
  or its screenshot shortcut; Android 13 and earlier send no
  `onScreenshotTaken`. A screenshot that `prevent` blocked may not be
  reported.
- **Android 15** and later answer `isRecording()` and send `onRecordingChanged`
  for a recording that shows the app's windows. A recording of a single other
  app does not count. Android 14 and earlier answer `false` and send nothing.
- **iOS** reads the capture state of the app's window scene (iOS 17 and later)
  or of its screen (iOS 15 and 16). It covers screen recording, AirPlay
  mirroring, and a wired display, but not a camera pointed at the screen.
- **iOS** does not use the known trick of drawing the app inside a secure
  text field's layer to blank it in screenshots. It relies on views that are
  not public and have changed between iOS versions; when they differ, the app
  goes blank or stays visible, and the app cannot tell which.
- **The simulator** reports screenshots from Device › Trigger Screenshot, not
  from `xcrun simctl io screenshot`.
