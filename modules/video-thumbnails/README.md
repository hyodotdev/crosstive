# @crosstive/video-thumbnails

A JPEG of one frame of a video, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV, Web.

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

## Install

```bash
npx crosstive add video-thumbnails
npm install
```

The example also uses `image-picker`, whose README says what it needs.

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/video-thumbnails). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/video-thumbnails/generated/reference.md),
which is generated from the module's Rust spec.
