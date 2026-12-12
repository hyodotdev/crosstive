---
title: ImagePicker
description: Photos and videos chosen in the system's own picker, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api image-picker
---

```bash
npx crosstive add image-picker
```

```ts
import { ImagePicker } from "@crosstive/image-picker";

const photos = await ImagePicker.pick("images", 5); // [] when closed
const avatar = await ImagePicker.pickCropped({ width: 1, height: 1 });
```

## Setup

Nothing. The system's picker needs no permission: the app receives only what
the user chose.

## What you get

Each asset is a copy in the cache directory, which the system may clear, so
upload or move it. `width` and `height` are as shown, after rotation, and
`durationMs` is set for videos.

## Platform notes

- **iOS always crops a square.** `aspect` applies on Android and the web.
- **On the web** call it from a tap or a key press; a browser opens its file
  picker at no other time. Each `uri` is a `blob:` URL that lasts as long as the
  page. `pickCropped` shows its own dialog.
- **Apple TV has no picker**, so every call rejects with `unavailable`.
- **A second picker** while one is open fails with `busy`.
- **Below Android 13** the system may show its file picker instead.
