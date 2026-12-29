---
title: ImagePicker
description: Photos and videos chosen in the system's own picker or taken with its camera, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api image-picker
---

```bash
npx crosstive add image-picker
```

```ts
import { ImagePicker } from "@crosstive/image-picker";

const photos = await ImagePicker.pick({ limit: 5 }); // [] when closed
const avatar = await ImagePicker.pickCropped({ width: 1, height: 1 });
```

## Setup

**iOS** requires two texts, in `crosstive.json`, that say why the app uses the
camera and the microphone. The build stops without them, also in an app that
only picks: Apple requires them of every app that contains the camera's code.
The user sees them only when `capture` opens the camera.

```json
{
  "ios": {
    "infoPlist": {
      "NSCameraUsageDescription": "Take a picture for your profile.",
      "NSMicrophoneUsageDescription": "Record sound with your videos."
    }
  }
}
```

Then build the app again. `pick` and `pickCropped` ask the user nothing: the app
receives only what they chose.

**Android** needs nothing: its camera app takes the picture. If your app or a
module such as BarcodeScanner declares the `CAMERA` permission, `capture` asks for it first, because
Android requires it then.

## Take a photo or a video

`capture` opens the system's camera, on iOS and Android, and returns the asset, or
`null` when the user closes it:

```tsx
import {
  ImagePicker,
  ImagePickerError,
  type Asset,
} from "@crosstive/image-picker";
import { useState } from "react";
import { Alert, Button, Image, Platform, View } from "react-native";

export function TakePhoto() {
  const [photo, setPhoto] = useState<Asset | null>(null);
  const take = async () => {
    try {
      const taken = await ImagePicker.capture({ side: "front" });
      if (taken) setPhoto(taken);
    } catch (error) {
      if (!(error instanceof ImagePickerError)) throw error;
      if (error.code === "permission-denied") {
        Alert.alert("Camera is off", "Allow the camera in Settings.");
      } else if (error.code === "unavailable") {
        Alert.alert("This device has no camera");
      } else {
        Alert.alert("Could not take a photo", error.message);
      }
    }
  };
  if (Platform.OS === "web" || Platform.isTV) return null;
  return (
    <View>
      <Button title="Take a photo" onPress={take} />
      {photo && (
        <Image
          source={{ uri: photo.uri }}
          style={{ width: 240, height: 240 }}
        />
      )}
    </View>
  );
}
```

For a video of at most ten seconds:

```ts
if (Platform.OS !== "web" && !Platform.isTV) {
  const video = await ImagePicker.capture({
    kind: "video",
    maxDurationMs: 10_000,
  });
}
```

- **`side: "front"`** opens the front camera first. Android camera apps may ignore
  it.
- **`maxDurationMs`** ends the recording. Without it the system's limit applies, ten
  minutes on iOS. Most Android camera apps respect it.
- The photo is not added to the photo library.
  [`MediaLibrary.save`](/modules/media-library) adds it.

## Choose Live Photos

`"live-photos"` offers photos that move: Live Photos on iOS, and Motion Photos on
Android and the web. Each comes with its video in `videoUri`:

```ts
import { ImagePicker } from "@crosstive/image-picker";

const [photo] = await ImagePicker.pick({ media: "live-photos", limit: 1 });
if (photo?.videoUri) console.log(photo.uri, photo.videoUri);
```

Android and the web offer every photo, so `videoUri` can be missing. The other kinds
never set it. [LivePhotoView](/modules/live-photos) shows the two and plays them
while the user presses the photo.

## Get back what Android interrupted

Android may end your app while the camera or a picker is open, most often on a
phone with little memory. The app then starts again, and the call that opened the
camera never answers. `pendingResultAndroid` returns what the user took or chose,
once, and `[]` when nothing is waiting. Call it when the app starts, on a screen
that is always there:

```tsx
import { ImagePicker, type Asset } from "@crosstive/image-picker";
import { useEffect, useState } from "react";
import { Alert, Button, Image, Platform, View } from "react-native";

export default function App() {
  const [photo, setPhoto] = useState<Asset | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    ImagePicker.pendingResultAndroid().then(
      ([asset]) => asset && setPhoto(asset),
      (error) => console.warn("The photo could not be read", error),
    );
  }, []);

  const take = async () => {
    if (Platform.OS === "web" || Platform.isTV) return;
    try {
      const taken = await ImagePicker.capture();
      if (taken) setPhoto(taken);
    } catch (error) {
      Alert.alert("No photo", String(error));
    }
  };

  return (
    <View>
      <Button title="Take a photo" onPress={take} />
      {photo && (
        <Image
          source={{ uri: photo.uri }}
          style={{ width: 240, height: 240 }}
        />
      )}
    </View>
  );
}
```

- **After `pick`** the list has every photo and video the user chose.
- **After `pickCropped`** it has the cropped photo. If the user had not cropped it
  yet, the crop screen opens first.
- **To try it,** take a photo, and before you accept it run
  `adb shell am kill <your package>`.

## What you get

Each asset is a copy in the cache directory, which the system may clear, so
upload or move it. `width` and `height` are as shown, after rotation, and
`durationMs` is set for videos.

## Errors

Every member rejects with an `ImagePickerError`. A member the platform does not
have rejects with a `CrosstiveError` whose code is `unavailable`. Closing a picker or the camera is
no error.

| Code                | When                                                                     |
| ------------------- | ------------------------------------------------------------------------ |
| `unavailable`       | `capture`: the device has no camera                                      |
| `permission-denied` | `capture`: the user does not allow the camera                            |
| `busy`              | A picker or the camera is already open, or the app is in the background  |
| `failed`            | The system reported a failure, or Android lost the result; see `message` |

## Platform notes

- **iOS always crops a square.** `aspect` applies on Android and the web. A wide
  photo that the user does not enlarge loses its sides.
- **On the web** call it from a tap or a key press; a browser opens its file
  picker at no other time. Each `uri` is a `blob:` URL that lasts as long as the
  page. `pickCropped` shows its own dialog.
- **Apple TV has no picker**, so every call rejects with `unavailable`.
- **`capture` is not on the web**, where it rejects with `unavailable`. The file
  picker of a phone's browser offers the camera itself, so `pick` works there.
- **The iOS simulator shows the camera's screen**, but its shutter does nothing.
  It has no video camera, so `capture({ kind: "video" })` rejects with
  `unavailable`. Take pictures on a device.
- **A second picker** while one is open fails with `busy`.
- **Below Android 13** the system may show its file picker instead.
