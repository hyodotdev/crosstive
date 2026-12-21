---
title: VideoThumbnails
description: A JPEG of one frame of a video, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api video-thumbnails
---

```bash
npx crosstive add video-thumbnails
```

```ts
import { VideoThumbnails } from "@crosstive/video-thumbnails";

const { uri, width, height } = await VideoThumbnails.generate(video.uri, {
  timeMs: 1000,
  maxSize: 480,
});
```

## Setup

Nothing.

## What the picture is

A JPEG in the cache directory, which the system may clear, so upload or move
it. It is turned upright, and `width` and `height` are as shown. `maxSize`
limits the longest side and never makes the picture larger than the video.
Without `timeMs` the picture is the first frame, and `quality` is `0.8` unless
you set it.

`uri` is a `file://` URI or an `https://` URL. A video that is missing, cannot
be opened, or holds only sound fails with `unreadable`.

## Platform notes

- **iOS, Apple TV, and Android take the key frame nearest to `timeMs`**, which
  can be a second or two away from it. The web seeks to the time itself.
- **Android reads an `https://` video only when the server allows requests for
  a part of a file**, which most do.
- **On the web** the picture is a `blob:` URL that lasts as long as the page.
  A video from another site can be read only when that site allows it (CORS);
  otherwise the call fails with `unreadable`. iPhone browsers load a video
  only after the user tapped the page.
