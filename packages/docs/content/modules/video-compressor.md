---
title: VideoCompressor
description: Smaller H.264 copies of videos for upload, implemented in Swift and Kotlin with the encoders of the device.
generated: api video-compressor
---

```bash
npx crosstive add video-compressor image-picker
```

```ts
import { ImagePicker } from "@crosstive/image-picker";
import { VideoCompressor } from "@crosstive/video-compressor";

const progress = VideoCompressor.onProgressed(({ progress }) => {
  console.log(`${Math.round(progress * 100)}%`); // a few times a second
});
const [video] = await ImagePicker.pick({ media: "videos", limit: 1 }); // undefined when closed
if (video) {
  const small = await VideoCompressor.compress(video.uri, { maxSize: 1280 });
  console.log(small.uri, small.size); // also width, height, and durationMs
}
progress.remove();
```

## Setup

Nothing for this module. ImagePicker, which chooses the file in these examples,
[needs two texts](/modules/image-picker#setup) in `crosstive.json`. On Android the module brings AndroidX Media3 into the app.

## What the copy is

An MP4 file in the cache directory with H.264 video and AAC sound. The system
may clear that directory, so upload or move the file. The video keeps its
shape and the way it is turned, and an HDR video is converted to standard
colors.

- **`maxSize`** limits the longest side, `1280` unless you set it. A smaller
  video keeps its size.
- **`bitrate`** is the video bits per second. Without it the module uses a
  tenth of a bit for each pixel at 30 frames a second, which is about
  2.8 Mbit/s at 1280 × 720. The copy never gets more bits than the file has:
  its size in bits divided by its length.

## When the video comes back unchanged

`compress` returns the file you passed, with the same `uri`, in two cases:

- the file is smaller than `skipBelowBytes`;
- its longest side is within `maxSize` and the file already has no more bits
  per second than `bitrate`, or than the default when you set none.

Compare `uri` with the one you passed to tell. An unchanged file is not
converted, so it keeps its own format.

## One at a time, and stopping

A second `compress` while one runs fails with `busy`. `cancel()` stops the one
that runs: its `compress` fails with `cancelled` and the partial file is
removed. A reload of the JavaScript stops it the same way.

```ts
if (Platform.OS !== "web" && !Platform.isTV) {
  try {
    await VideoCompressor.compress(video.uri);
  } catch (error) {
    if (!(error instanceof VideoCompressorError && error.code === "cancelled"))
      throw error;
  }
}
```

`metadata(uri)` reads the shown size, the length in milliseconds, and the file
size of any video file without compressing it.

## Compress, then upload

This example also uses [Transfer](/modules/transfer).

```bash
npx crosstive add transfer
```

```tsx
import { ImagePicker } from "@crosstive/image-picker";
import { Transfer, TransferError } from "@crosstive/transfer";
import {
  VideoCompressor,
  VideoCompressorError,
} from "@crosstive/video-compressor";
import { useState } from "react";
import { Alert, Button, Text } from "react-native";

export function VideoUpload() {
  const [percent, setPercent] = useState<number | null>(null);

  const send = async () => {
    const progress = VideoCompressor.onProgressed(({ progress }) =>
      setPercent(Math.round(progress * 100)),
    );
    try {
      const [video] = await ImagePicker.pick({ media: "videos", limit: 1 });
      if (!video) return; // the user closed the picker
      // Files under 5 MB go up as they are.
      const small = await VideoCompressor.compress(video.uri, {
        maxSize: 720,
        skipBelowBytes: 5 * 1024 * 1024,
      });
      await Transfer.upload("video", small.uri, "https://example.com/upload", {
        method: "put",
        // Without it the type comes from the file name.
        mimeType: small.uri === video.uri ? undefined : "video/mp4",
      });
    } catch (error) {
      const isCancelled =
        (error instanceof VideoCompressorError ||
          error instanceof TransferError) &&
        error.code === "cancelled";
      if (!isCancelled) Alert.alert("The video was not sent", String(error));
    } finally {
      progress.remove();
      setPercent(null);
    }
  };

  // Only one of them has something to stop.
  const cancel = () => {
    VideoCompressor.cancel();
    Transfer.cancel("video");
  };

  return percent === null ? (
    <Button title="Send a video" onPress={send} />
  ) : (
    <>
      <Text>{percent}%</Text>
      <Button title="Cancel" onPress={cancel} />
    </>
  );
}
```

On the web and Apple TV, where `Platform.OS === "web" || Platform.isTV`, upload
`video.uri` as it is.

## Platform notes

- **`uri` is a `file://` URI.** A file that is missing, or holds no video,
  fails with `unreadable`.
- **The web and Apple TV** have no implementation: `metadata` and `compress`
  reject with `unavailable`, and `onProgressed` never fires.
- **On iOS** the app has about half a minute in the background. A longer
  `compress` then ends with `failed`: start it again when the app is back.
- **Android** may encode at a slightly different size or bit rate when the
  device's encoder does not take the one asked for. A video with HDR needs
  Android 10 or later; below it `compress` fails with `failed`.
- **A file whose sound has more than two channels** gets stereo sound on iOS.
