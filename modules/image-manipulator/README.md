# @crosstive/image-manipulator

Smaller JPEG copies of pictures for upload, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { ImageManipulator } from "@crosstive/image-manipulator";

const { uri, width, height } = await ImageManipulator.resize(
  photo.uri,
  1080,
  0.8,
);
```

## Install

```bash
npx crosstive add image-manipulator
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/image-manipulator). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/image-manipulator/generated/reference.md),
which is generated from the module's Rust spec.
