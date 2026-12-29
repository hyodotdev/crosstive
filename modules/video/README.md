# @crosstive/video

A video player view, implemented in Swift with AVPlayer, in Kotlin with Media3
ExoPlayer, and with a video element on the web.

**Works on:** iOS, Android, Apple TV, Web.

```tsx
import { Video } from "@crosstive/video";

<Video
  source="https://example.com/movie.mp4"
  controls
  style={{ width: "100%", aspectRatio: 16 / 9 }}
/>;
```

## Install

```bash
npx crosstive add video
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

It plays files such as MP4 and HLS streams everywhere (with the app's hls.js
in browsers without HLS of their own), and DASH on Android;
`kind` says which a URL holds when its ending does not.

Behavior, setup for Picture in Picture and background sound, formats, and
platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/video). Every prop, command,
event, and type is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/video/generated/reference.md),
which is generated from the module's Rust spec.
