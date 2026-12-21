---
title: VideoCompressor
description: Smaller H.264 copies of videos for upload, implemented in Swift and Kotlin with the encoders of the device.
generated: api video-compressor
---

```bash
npx crosstive add video-compressor
```

```ts
import { Platform } from "react-native";
import { VideoCompressor } from "@crosstive/video-compressor";

// A browser and Apple TV upload the video as it is.
if (Platform.OS !== "web" && !Platform.isTV) {
  const progress = VideoCompressor.onProgress(({ fraction }) => {
    // A few times a second, from 0 to 1.
  });
  const small = await VideoCompressor.compress(video.uri, { maxSize: 1280 });
  progress.remove();
  await upload(small.uri); // {uri, width, height, durationMs, size}
}
```

## Setup

Nothing. On Android the module brings AndroidX Media3 into the app.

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
    await VideoCompressor.compress(video.uri, {});
  } catch (error) {
    if (!(error instanceof VideoCompressorError && error.code === "cancelled"))
      throw error;
  }
}
```

`metadata(uri)` reads the shown size, the length in milliseconds, and the file
size of any video file without compressing it.

## Compress, then upload

```tsx
import { ImagePicker } from "@crosstive/image-picker";
import {
  VideoCompressor,
  VideoCompressorError,
} from "@crosstive/video-compressor";
import { useState } from "react";
import { Button, Text } from "react-native";

export function VideoUpload() {
  const [percent, setPercent] = useState<number | null>(null);

  const send = async () => {
    const [video] = await ImagePicker.pick("videos", 1);
    if (!video) return; // the user closed the picker
    const progress = VideoCompressor.onProgress(({ fraction }) =>
      setPercent(Math.round(fraction * 100)),
    );
    try {
      // Files under 5 MB go up as they are.
      const small = await VideoCompressor.compress(video.uri, {
        maxSize: 720,
        skipBelowBytes: 5 * 1024 * 1024,
      });
      const body = await (await fetch(small.uri)).blob();
      await fetch("https://example.com/upload", { method: "PUT", body });
    } catch (error) {
      if (!(error instanceof VideoCompressorError)) throw error;
      if (error.code !== "cancelled") throw error;
    } finally {
      progress.remove();
      setPercent(null);
    }
  };

  return percent === null ? (
    <Button title="Send a video" onPress={send} />
  ) : (
    <>
      <Text>{percent}%</Text>
      <Button title="Cancel" onPress={() => VideoCompressor.cancel()} />
    </>
  );
}
```

On the web and Apple TV, skip `compress` as the first example does and upload
`video.uri`.

## Platform notes

- **`uri` is a `file://` URI.** A file that is missing, or holds no video,
  fails with `unreadable`.
- **The web and Apple TV** have no implementation: `metadata` and `compress`
  reject with `unavailable`, and `onProgress` never fires.
- **Android** may encode at a slightly different size or bit rate when the
  device's encoder does not take the one asked for. A video with HDR needs
  Android 10 or later; below it `compress` fails with `failed`.
- **A file whose sound has more than two channels** gets stereo sound on iOS.
