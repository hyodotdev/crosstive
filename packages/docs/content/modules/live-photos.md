---
title: LivePhotos
description: Live Photos of an iPhone and Motion Photos of an Android phone, which play while the user presses them, on iOS, Android, and the web.
generated: api live-photos
---

```bash
npx crosstive add live-photos image-picker
```

A photo that moves is two files: a still photo and a short video. Let the user choose one,
then give both to a `LivePhotoView`:

```tsx
import { useState } from "react";
import { Button, View } from "react-native";

import { ImagePicker, type Asset } from "@crosstive/image-picker";
import { LivePhotoView } from "@crosstive/live-photos";

export function Memory() {
  const [photo, setPhoto] = useState<Asset>();

  const choose = async () => {
    const [chosen] = await ImagePicker.pick({ media: "live-photos", limit: 1 });
    if (chosen) setPhoto(chosen);
  };

  return (
    <View>
      {photo?.videoUri && (
        <LivePhotoView
          style={{ width: "100%", aspectRatio: photo.width / photo.height }}
          photoUri={photo.uri}
          videoUri={photo.videoUri}
        />
      )}
      <Button title="Choose a Live Photo" onPress={choose} />
    </View>
  );
}
```

The user presses the photo to play it, with its sound, and lets go to stop it. Nothing else is
needed.

`videoUri` is missing when the chosen photo does not move. On iOS the picker offers only
Live Photos. Android's picker and a browser offer every photo, so show a photo without a
video in an ordinary [`Image`](/modules/image).

## Play it yourself

```tsx
import { useRef } from "react";
import { Button } from "react-native";

import {
  LivePhotoView,
  type LivePhotoViewHandle,
} from "@crosstive/live-photos";

export function Memory(props: { photo: string; video: string }) {
  const view = useRef<LivePhotoViewHandle>(null);

  return (
    <>
      <LivePhotoView
        ref={view}
        style={{ width: 300, height: 400 }}
        photoUri={props.photo}
        videoUri={props.video}
        contentFit="cover"
        muted
        playsOnPress={false}
      />
      <Button title="Play" onPress={() => view.current?.play()} />
    </>
  );
}
```

`onStarted` and `onEnded` tell when it plays, by `play` or by a press. Wait for `onLoaded`
before you call `play`.

A browser can refuse the sound, for example before the user has tapped the page. The video then
plays without it.

## Keep the files as they are

An iPhone writes the same ID into the photo and the video, and iOS plays them only when
the IDs match. Store and upload both files unchanged. A photo that was resized,
converted, or compressed has lost its ID, and `onFailed` reports `unreadable`.

Android and the web play any photo with any video.

A photo from an iPhone is usually HEIC with a QuickTime video. Safari shows both. Other
browsers show no HEIC, so convert the photo for them on your server, and keep the original for
iPhones.

## When it cannot play

| `reason`     | When                                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| `not-found`  | A file is not there, or the browser cannot load it. The photo still shows when only the video is missing. |
| `unreadable` | A file is damaged, or on iOS the two are not of one Live Photo.                                           |

On iOS and Android the files are on the device, as `file://` URIs. Download one from your
server with [`Transfer`](/modules/transfer) first. A browser takes `https://` and `blob:`
URLs.
