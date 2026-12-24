# @crosstive/text-recognition

Reads the text in photos and scans on the device, line by line with its place.
Implemented in Swift with Vision and in Kotlin with ML Kit.

**Works on:** iOS, Android, Apple TV.

```ts
import { TextRecognition } from "@crosstive/text-recognition";

const uri = "file:///path/to/photo.jpg"; // such as from an image picker
const { text, lines } = await TextRecognition.read(uri, {
  languages: ["ko", "en"],
});
```

## Install

```bash
npx crosstive add text-recognition
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/text-recognition). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/text-recognition/generated/reference.md),
which is generated from the module's Rust spec.
