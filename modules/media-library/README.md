# @crosstive/media-library

The photos and videos of the library with thumbnails for React Native, and saving
and deleting them, implemented in Swift and Kotlin. Browsers have no photo library,
so on the web every member rejects with `unavailable`.

**Works on:** iOS, Android, Apple TV (part of it).

```ts
import { MediaLibrary } from "@crosstive/media-library";

if ((await MediaLibrary.requestPermission()) !== "denied") {
  const [newest] = await MediaLibrary.photos({ limit: 1 }); // newest first
  const uri = await MediaLibrary.thumbnail(newest.id, 512); // for an <Image>
}
```

## Install

```bash
npx crosstive add media-library
npm install
```

Set `NSPhotoLibraryUsageDescription` and `NSPhotoLibraryAddUsageDescription`
under `ios.infoPlist` in `crosstive.json`. An app that lists videos also adds
`android.permission.READ_MEDIA_VIDEO` to `android.permissions`.

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/media-library). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/media-library/generated/reference.md),
which is generated from the module's Rust spec.
