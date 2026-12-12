---
title: MediaLibrary
description: Photo library access and thumbnails on iOS, Apple TV, and Android, implemented in Swift and Kotlin.
generated: api media-library
---

```bash
npx crosstive add media-library
```

```tsx
import { Image } from "react-native";
import { MediaLibrary } from "@crosstive/media-library";

const access = await MediaLibrary.requestPermission(); // "granted", "limited", or "denied"
const photos = await MediaLibrary.photos(0, 30); // newest first
const uri = await MediaLibrary.thumbnail(photos[0].id, 512);

<Image source={{ uri }} style={{ width: 256, height: 256 }} />;
```

## Setup

- **iOS** requires `NSPhotoLibraryUsageDescription`. Add its text under
  `ios.infoPlist` in `crosstive.json` and build the app again. Without
  it iOS stops the app when it asks for the photos.
- **Android** needs nothing from you: the build adds the permission to read
  images, and `requestPermission` shows the system prompt. In an app you
  maintain by hand, `npx crosstive doctor` names the permission to add.

## Reading photos

`photos(offset, limit)` returns up to `limit` photos, newest first, after
skipping `offset`, so pages follow one another:

```ts
const first = await MediaLibrary.photos(0, 30);
const second = await MediaLibrary.photos(30, 30);
```

A page shorter than `limit` is the last one. A call before the user allowed
the photos fails with `permission-denied`.

`thumbnail(id, size)` writes a JPEG that fits `size` pixels on its longer
side to the cache directory and returns its `file://` URI. The same photo and
size return the same file. For a full-screen view, pass the screen's longer
side in pixels.

## Platform notes

- **`limited` means the user shared only some photos**, and the calls see only
  those. iOS and Android 14 or later offer it; earlier Android versions return
  `granted` or `denied`.
- **Apple TV shows the photos of its user's iCloud account.**
- **Browsers have no photo library**, so on the web every member rejects with
  `unavailable`. [ImagePicker](/modules/image-picker) lets the user choose a
  photo there.
