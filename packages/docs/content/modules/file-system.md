---
title: FileSystem
description: Reads and writes the app's files, implemented once in Rust.
generated: api file-system
---

```bash
npx crosstive add file-system
```

```ts
import { FileSystem } from "@crosstive/file-system";

const notes = FileSystem.documentDirectory() + "notes.json";
await FileSystem.writeText(notes, JSON.stringify({ title: "Hello" }));
await FileSystem.readText(notes); // '{"title":"Hello"}'

const info = await FileSystem.info(notes); // null when nothing is there
info?.size; // 17
```

## Setup

Nothing.

## Locations

A location is a `file://` URI or a path that starts with `/`. The URIs other
modules return, such as a picked photo or a recording, work as they are.

| Directory             | Holds                                         |
| --------------------- | --------------------------------------------- |
| `documentDirectory()` | Files the app keeps until it is uninstalled   |
| `cacheDirectory()`    | Files the system may delete when space is low |

Both end in `/`, so a name is appended to them. They are inside the app's own
storage: no permission is needed, and other apps cannot read them.

## Behavior

- **A write replaces the file** and does not create the directory above it:
  call `makeDirectory` first, which also creates the directories above.
- **`info` returns `null`** when nothing is at the location; reading it
  fails with `not-found`.
- **`remove` deletes a directory with everything in it** and does nothing when
  nothing is there.
- **`readText` reads UTF-8.** Another encoding fails with `not-text`; read it
  with `readBytes`.
- **A whole file is in memory** while it is read or written. Upload a large
  file with `fetch(uri)` instead of reading it here.

## Platform notes

- **On the web** the browser stores the files of the document directory, and
  the cache directory lasts as long as the page. An empty directory is gone
  after a reload. A `blob:` URL is not a location: read it with `fetch`.
- **On Android** a `content://` URI is not a location. The modules that hand
  out files copy them and return `file://` URIs.
