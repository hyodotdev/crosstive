# @crosstive/live-photos

Photos that move, in a React Native app: a Live Photo of an iPhone or a Motion Photo of an
Android phone, which plays while the user presses it.

**Works on:** iOS, Android, Web.

```tsx
import { LivePhotoView } from "@crosstive/live-photos";

export function Memory(props: { photo: string; video: string }) {
  return (
    <LivePhotoView
      style={{ width: "100%", aspectRatio: 3 / 4 }}
      photoUri={props.photo}
      videoUri={props.video}
      contentFit="cover"
    />
  );
}
```

`ImagePicker.pick({ media: "live-photos", limit: 1 })` of `@crosstive/image-picker` gives both files.

## Install

```bash
npx crosstive add live-photos
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/live-photos). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/live-photos/generated/reference.md),
which is generated from the module's Rust spec.
