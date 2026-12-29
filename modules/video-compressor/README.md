# @crosstive/video-compressor

Smaller H.264 copies of videos for upload, implemented in Swift and Kotlin with the encoders of the device.

**Works on:** iOS, Android.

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

## Install

```bash
npx crosstive add video-compressor
npm install
```

The example also uses `image-picker`, whose README says what it needs.

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/video-compressor). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/video-compressor/generated/reference.md),
which is generated from the module's Rust spec.
