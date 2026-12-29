---
title: Camera
description: Shows the camera inside the app, takes photos, and records videos, with zoom, flash, and focus. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api camera
---

```bash
npx crosstive add camera
```

```tsx
import { Camera, CameraView } from "@crosstive/camera";
import { useEffect } from "react";
import { Button, View } from "react-native";

export function Snapshot() {
  // The view shows the camera once the user allows it.
  useEffect(() => {
    Camera.requestPermission().catch(console.warn);
  }, []);

  const take = async () => {
    const photo = await Camera.takePhoto();
    console.log(photo.uri, photo.width, photo.height);
  };

  return (
    <View style={{ flex: 1 }}>
      <CameraView style={{ flex: 1 }} />
      <Button title="Take a photo" onPress={take} />
    </View>
  );
}
```

`CameraView` shows the picture, and the members of `Camera` act on it.

**Which module to use.** For one photo or video without a screen of your own,
the system's camera is less work: `capture` of
[ImagePicker](/modules/image-picker). To read codes, use
[BarcodeScanner](/modules/barcode-scanner).

## Setup

- **iOS** requires the texts it shows with its two questions. Add them in
  `crosstive.json` and build the app again:

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSCameraUsageDescription": "Take photos for your notes.",
        "NSMicrophoneUsageDescription": "Record the sound of your videos."
      }
    }
  }
  ```

- **Android** needs nothing from you: the build adds the `CAMERA` and
  `android.permission.RECORD_AUDIO` permissions. In an app you maintain by hand,
  `npx crosstive doctor` names them.
- **The web** needs an `https://` page or `localhost`.

## A camera screen

Photos and videos, both cameras, and focus at a tap:

```tsx
import {
  Camera,
  CameraError,
  CameraView,
  type CameraFailure,
  type CameraSide,
} from "@crosstive/camera";
import { useEffect, useState } from "react";
import {
  Button,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

export function CameraScreen({ onTaken }: { onTaken: (uri: string) => void }) {
  const [asked, setAsked] = useState(false);
  const [ready, setReady] = useState(false);
  const [side, setSide] = useState<CameraSide>("back");
  const [recording, setRecording] = useState(false);
  const [failure, setFailure] = useState<CameraFailure | null>(null);

  useEffect(() => {
    Camera.requestPermission()
      .catch(console.warn) // the view says what is wrong
      .finally(() => setAsked(true));
  }, []);

  const report = (error: unknown) => {
    if (!(error instanceof CameraError)) throw error;
    console.warn(error.code, error.message);
  };

  const takePhoto = () =>
    Camera.takePhoto()
      .then(({ uri }) => onTaken(uri))
      .catch(report);

  const record = async () => {
    try {
      const sound = await Camera.requestMicrophonePermission();
      setRecording(true);
      const muted = sound !== "granted";
      const { uri } = await Camera.record({ muted, maxDurationMs: 60_000 });
      onTaken(uri);
    } catch (error) {
      report(error);
    } finally {
      setRecording(false);
    }
  };

  if (!asked) return null;
  return (
    <View style={styles.screen}>
      <Pressable
        style={styles.screen}
        onPress={({ nativeEvent }) =>
          Camera.focus(nativeEvent.locationX, nativeEvent.locationY)
        }
      >
        <CameraView
          pointerEvents="none"
          style={styles.screen}
          mode="video"
          side={side}
          onStarted={() => {
            setReady(true);
            setFailure(null);
          }}
          onFailed={setFailure}
        />
      </Pressable>
      {failure !== null && <Text>{failure.message}</Text>}
      {failure?.reason === "permission-denied" && Platform.OS !== "web" && (
        <Button title="Settings" onPress={() => Linking.openSettings()} />
      )}
      <Button title="Photo" disabled={!ready} onPress={takePhoto} />
      <Button
        title={recording ? "Stop" : "Record"}
        disabled={!ready}
        onPress={recording ? Camera.stopRecording : record}
      />
      <Button
        title="Flip"
        onPress={() => setSide(side === "back" ? "front" : "back")}
      />
    </View>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1 } });
```

Keep the view on the screen after a refusal: it starts by itself when the user
allows the camera in the settings and comes back.

## The permissions

`requestPermission()` asks for the camera, and `requestMicrophonePermission()`
for the microphone, which only a video with sound needs. Ask for the microphone
when the user first records. Each returns the answer, and asks when the user can
still give one. The answer is a text, so compare it: `if ("denied")` is true
too. `permission()` and `microphonePermission()` never ask.

| Access      | Meaning                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `granted`   | The app may use it                                                                                                                    |
| `denied`    | The user refused. Android asks once more when you request it again; after that only the settings (`Linking.openSettings()`) change it |
| `not-asked` | The app has not asked, the user closed Android's question without an answer, or the browser does not tell                             |

## The view

| Prop           | Does                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `side`         | `"back"` unless set, `"front"`, or `"external"`, such as a camera on an iPad's cable                                      |
| `cameraId`     | One camera of `Camera.cameras()`, in place of `side`                                                                      |
| `mode`         | `"photo"` unless set, for photos in the camera's usual size, or `"video"`, which `record` needs                           |
| `flash`        | For photos: `"off"` unless set, `"on"`, or `"auto"`                                                                       |
| `torch`        | Keeps the light on, where the camera has one                                                                              |
| `zoom`         | `1` is the normal lens. From `minZoom`, under `1` with an ultra wide lens, to `maxZoom` of `onStarted`                    |
| `exposure`     | Brighter or darker than measured, in steps of exposure: `1` lets in twice the light                                       |
| `contentFit`   | `"cover"` unless set, which fills the view and cuts off the edges, or `"contain"`, which shows all that a photo will have |
| `mirrored`     | Mirrors the photos and videos of the front camera, as the view shows them. On the web only the photos                     |
| `photoQuality` | JPEG quality from `0` to `1`; `0.9` unless set                                                                            |
| `videoQuality` | `"sd"`, `"hd"`, `"fhd"` unless set, or `"uhd"`. A camera without that size uses the next smaller one                      |
| `paused`       | Turns the camera off and keeps the view                                                                                   |

The view has no button or frame of its own: lay your own views over it. It takes
its size from `style`.

The camera runs only while the view is on screen, the app is in front, and
`paused` is not set. Show one `CameraView` at a time: most devices run one
camera only.

`side`, `cameraId`, `mode`, and `videoQuality` start the camera anew, so the
picture stops for a moment, and `onStarted` comes again. On Android `photoQuality`
does so too, and `mirrored` in the `"video"` mode. During a recording that waits until it
ends. The other props change at once.

### Events

- **`onStarted`** reports that the picture shows, and what the camera can do:
  `hasTorch`, `minZoom`, and `maxZoom`. Photos can be taken from here on.
- **`onFailed`** reports why there is no picture:

| `reason`            | When                                                     | Then                                                                               |
| ------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `permission-denied` | The user refused the camera, or the app has not asked    | The view starts by itself when the app comes to the front with the permission      |
| `unavailable`       | The device has no such camera                            | Offer another way, such as choosing a picture                                      |
| `busy`              | Another app has the camera, or shares the screen on iPad | iOS and Android start again when it is free; on the web, pause and resume the view |
| `failed`            | Another failure; `message` says which                    | Pause and resume the view to try again                                             |

## Photos

```ts
import { Camera } from "@crosstive/camera";

const { uri, width, height } = await Camera.takePhoto({ sound: false });
```

A photo is a JPEG file, upright however the device is held. `width` and `height`
are the size as it is seen. The system may delete the file, so move one you keep
with [FileSystem](/modules/file-system), or into the user's photos with
[MediaLibrary](/modules/media-library).

`sound: false` leaves out the shutter sound, except before iOS 18 and in
countries that require it.

## Videos

```ts
import { Camera } from "@crosstive/camera";

const { uri, durationMs } = await Camera.record({
  maxDurationMs: 30_000,
  maxBytes: 50_000_000,
});
```

`record` returns when the recording ends: after `Camera.stopRecording()`, at a
limit, when the storage is full, or when the view or the app leaves the screen,
with what was recorded so far. `muted: true` records no sound and needs no microphone. A `stopRecording()`
that comes before the first picture is recorded can make `record` reject with
`failed`.

`pauseRecording()` and `resumeRecording()` leave a gap out of the video. iOS has
them from version 18; before it they do nothing.

The file is an MP4 on Android and a QuickTime movie on iOS. Make it smaller with
[VideoCompressor](/modules/video-compressor), and play it with
[Video](/modules/video).

## Choose a camera

```ts
import { Camera } from "@crosstive/camera";

const cameras = await Camera.cameras();
const front = cameras.filter(({ side }) => side === "front");
console.log(front.map(({ id, name }) => `${id}: ${name}`));
```

The first camera of a side is the one the view uses for `side`. On an iPhone
with several lenses that is the one that changes between them while the user
zooms, so an app rarely needs `cameraId`.

## Errors

| Code                | When                                                                           |
| ------------------- | ------------------------------------------------------------------------------ |
| `not-running`       | No `CameraView` shows its picture. Wait for `onStarted`                        |
| `permission-denied` | `record` with sound, and the app may not use the microphone                    |
| `busy`              | A photo or a recording is in progress, or a permission is asked for off screen |
| `wrong-mode`        | `record` while the view's `mode` is not `"video"`                              |
| `unavailable`       | A browser opened the page without HTTPS                                        |
| `failed`            | The camera or the microphone reported a failure; `message` holds it            |

## Platform notes

- **Apple TV** has no camera for this: every call rejects with `unavailable`, and
  the view draws nothing.
- **The web** takes a photo from the picture, so it is as large as the picture.
  A recording is an MP4 or a WebM file, whichever the browser writes, and `uri`
  is a `blob:` URL. A recording is never mirrored. There is no flash, no shutter
  sound, and no `focus`, and `side: "external"` is taken as `"back"`. `torch`,
  `zoom`, and `exposure` work where the browser offers them, mostly Chrome on
  Android. `cameras()` is empty until the user allowed the camera.
- **`focus`** holds until the picture changes on iOS, and for 5 seconds on
  Android.
- **When the screen turns**, the picture stays upright.
- **The front camera** shows a mirrored picture. Its photos and videos are not
  mirrored unless `mirrored` is set.
- **Simulators** have no camera: the view reports `unavailable` on iOS. The
  Android emulator shows a virtual room.

## Coming from `expo-camera`

- `requestPermission()` and `requestMicrophonePermission()` replace the
  `useCameraPermissions` and `useMicrophonePermissions` hooks.
- `takePhoto` and `record` are members of `Camera`, so you need no ref.
- `side` replaces `facing`, and `mode` takes `"photo"` in place of `"picture"`.
- `torch` replaces `enableTorch`, and `zoom` counts from `1`, the normal lens, in
  place of `0` to `1`.
- `photoQuality` is a prop, and `maxDurationMs` and `maxBytes` replace
  `maxDuration` and `maxFileSize`.
- Barcodes are read by [BarcodeScanner](/modules/barcode-scanner).
