# @crosstive/video-compressor

Smaller H.264 copies of videos for upload, implemented in Swift and Kotlin with the encoders of the device.

**Works on:** iOS, Android.

```ts
import { VideoCompressor } from "@crosstive/video-compressor";

const small = await VideoCompressor.compress(video.uri, { maxSize: 1280 });
await upload(small.uri); // {uri, width, height, durationMs, size}
```

## Install

```bash
npx crosstive add video-compressor
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/video-compressor). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/video-compressor/generated/reference.md),
which is generated from the module's Rust spec.
