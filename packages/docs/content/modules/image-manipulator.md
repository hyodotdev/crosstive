---
title: ImageManipulator
description: Smaller, cropped, turned, or mirrored copies of pictures as JPEG, PNG, or WebP, implemented in Swift and Kotlin, and in TypeScript on the web.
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

## Crop, turn, and mirror

`edit` applies a list of steps, each to what the one before it made. Lengths are
pixels of the picture at that point, with the first step on the upright picture.

```ts
import { ImageManipulator } from "@crosstive/image-manipulator";

async function avatar(uri: string, width: number, height: number) {
  const side = Math.min(width, height);
  return ImageManipulator.edit(
    uri,
    [
      {
        type: "crop",
        x: Math.floor((width - side) / 2),
        y: Math.floor((height - side) / 2),
        width: side,
        height: side,
      },
      { type: "resize", width: 256 },
    ],
    { quality: 0.8 },
  );
}
```

| Step                                    | What it does                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `{ type: "crop", x, y, width, height }` | Keeps a part, which must lie inside the picture                                                                        |
| `{ type: "rotate", degrees }`           | Turns it clockwise. Other angles than 90, 180, and 270 make it larger; its corners are transparent, or white in a JPEG |
| `{ type: "flip", direction }`           | Mirrors it, `"horizontal"` as in a mirror, or `"vertical"`                                                             |
| `{ type: "resize", width?, height? }`   | Makes it this size, also larger. One length keeps the shape; both stretch it                                           |

`edit(uri, [])` changes only the format. A step that cannot be done fails with
`invalid-step`, and the message says which one and why.

## Choose a format

| `format`         | Good for                                | Written by                                                                                               |
| ---------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `jpeg` (default) | Photos. Transparent parts become white  | Every platform                                                                                           |
| `png`            | Drawings and transparency, without loss | Every platform                                                                                           |
| `webp`           | Both, in a smaller file                 | Android and most browsers. iOS, Apple TV, and Safari read WebP but cannot write it: `unsupported-format` |

To use WebP where it exists, try it and fall back:

```ts
import {
  ImageManipulator,
  ImageManipulatorError,
} from "@crosstive/image-manipulator";

async function smallest(uri: string) {
  try {
    return await ImageManipulator.edit(uri, [], { format: "webp" });
  } catch (error) {
    if (
      error instanceof ImageManipulatorError &&
      error.code === "unsupported-format"
    )
      return ImageManipulator.edit(uri, []);
    throw error;
  }
}
```

## What the copy is

A new file in the cache directory; the original stays as it is. The copy is
turned upright, and what the original says about itself, such as where it was
taken, is left out. `resize` makes a JPEG at most `maxWidth` pixels wide and
never larger than the original, and reads even a very large photo with little
memory. `edit` reads the whole picture, so make a large photo smaller with
`resize` first.

A file that is missing or is not a picture fails with `unreadable`. So does a URI
other than `file://` on iOS and Android, such as the `content://` one that
[DocumentPicker](/modules/document-picker) returns with `copy: false`.

On the web a copy is a `blob:` URL that lasts as long as the page, and a
picture from another site can be read only when that site allows it (CORS).
