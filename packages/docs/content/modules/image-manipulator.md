---
title: ImageManipulator
description: Smaller JPEG copies of pictures for upload, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api image-manipulator
---

```bash
npx crosstive add image-manipulator image-picker
```

```ts
import { ImageManipulator } from "@crosstive/image-manipulator";
import { ImagePicker } from "@crosstive/image-picker";

const [photo] = await ImagePicker.pick("images", 1); // undefined when closed
if (photo) {
  // A JPEG at most 1080 pixels wide, at 80 percent quality.
  const small = await ImageManipulator.resize(photo.uri, 1080, 0.8);
  console.log(small.uri, small.width, small.height);
}
```

## Setup

Nothing for this module. ImagePicker, which chooses the file in these examples,
[needs two texts](/modules/image-picker#setup) in `crosstive.json`.

## What the copy is

A JPEG in the cache directory, at most `maxWidth` pixels wide and never larger
than the original. It is turned upright, and what the original says about
itself, such as where it was taken, is left out. Transparency is lost, because
a JPEG has none.

A file that is missing or is not a picture fails with `unreadable`.

On the web the copy is a `blob:` URL that lasts as long as the page, and a
picture from another site can be read only when that site allows it (CORS).
