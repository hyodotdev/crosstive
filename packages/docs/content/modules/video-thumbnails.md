---
title: VideoThumbnails
description: A JPEG of one frame of a video, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api video-thumbnails
---

```bash
npx crosstive add video-thumbnails image-picker
```

```ts
import { ImagePicker } from "@crosstive/image-picker";
import { VideoThumbnails } from "@crosstive/video-thumbnails";

const [video] = await ImagePicker.pick({ media: "videos", limit: 1 }); // undefined when closed
if (video) {
  const { uri, width, height } = await VideoThumbnails.generate(video.uri, {
    positionMs: 1000,
    maxSize: 480,
  });
}
```

## Setup

Nothing for this module. ImagePicker, which chooses the file in these examples,
[needs two texts](/modules/image-picker#setup) in `crosstive.json`.

## A poster for a picked video

```tsx
import { ImagePicker } from "@crosstive/image-picker";
import { VideoThumbnails } from "@crosstive/video-thumbnails";
import { useState } from "react";
import { Alert, Button, Image } from "react-native";

export function Poster() {
  const [poster, setPoster] = useState<string | null>(null);

  const choose = async () => {
    try {
      const [video] = await ImagePicker.pick({ media: "videos", limit: 1 });
      if (!video) return; // the user closed the picker
      const frame = await VideoThumbnails.generate(video.uri, { maxSize: 640 });
      setPoster(frame.uri);
    } catch (error) {
      // Such as `unreadable`: not a video, or the file is gone.
      Alert.alert("Could not make a poster", String(error));
    }
  };

  return (
    <>
      <Button title="Choose a video" onPress={choose} />
      {poster && (
        <Image source={{ uri: poster }} style={{ aspectRatio: 16 / 9 }} />
      )}
    </>
  );
}
```

Upload the picture like any file: `fetch(frame.uri)` gives its bytes.

## What the picture is

A JPEG in the cache directory, which the system may clear, so upload or move
it. It is turned upright, and `width` and `height` are as shown. `maxSize`
limits the longest side and never makes the picture larger than the video.
Without `positionMs` the picture is the first frame, a time past the end gives one
near the end, and `quality` is `0.8` unless
you set it.

`uri` is a `file://` URI or an `https://` URL. A video that is missing, cannot
be opened, or holds only sound fails with `unreadable`.

## Platform notes

- **iOS, Apple TV, and Android take the key frame nearest to `positionMs`**, which
  can be a second or two away from it. The web seeks to the time itself.
- **Android reads an `https://` video only when the server allows requests for
  a part of a file**, which most do.
- **Android also reads a video bundled with the app**, by its
  `android.resource://` URI.
- **On the web** the picture is a `blob:` URL that lasts as long as the page.
  A video from another site can be read only when that site allows it (CORS);
  otherwise the call fails with `unreadable`. iPhone browsers load a video
  only after the user tapped the page.
