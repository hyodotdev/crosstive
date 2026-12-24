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

Pass a name that the app did not choose, such as one from `list` or from the
user, through `encodeURIComponent`: in a URI, `%20` stands for a space.

## Common tasks

```ts
import { FileSystem, FileSystemError } from "@crosstive/file-system";

const drafts = FileSystem.documentDirectory() + "drafts/";

// Make a directory, with the directories above it.
await FileSystem.makeDirectory(drafts);

// Keep a file from the cache, which the system may clear.
const cached = FileSystem.cacheDirectory() + "note.txt";
await FileSystem.writeText(cached, "Buy milk");
await FileSystem.copy(cached, drafts + "note.txt");

// List the names in a directory, and look at each entry.
for (const name of await FileSystem.list(drafts)) {
  const info = await FileSystem.info(drafts + encodeURIComponent(name));
  console.log(name, info?.isDirectory, info?.size, info?.modifiedAt);
}

// Bytes in and out.
await FileSystem.writeBytes(drafts + "data.bin", new Uint8Array([1, 2, 3]));
const bytes = new Uint8Array(await FileSystem.readBytes(drafts + "data.bin"));

// Move or rename, then delete the directory with everything in it.
await FileSystem.rename(drafts + "data.bin", drafts + "data-1.bin");
await FileSystem.remove(drafts);
```

A failure is a `FileSystemError` whose `code` says why:

```ts
try {
  const settings = JSON.parse(await FileSystem.readText(file));
} catch (error) {
  if (error instanceof FileSystemError && error.code === "not-found") {
    // First start: nothing saved yet.
  } else {
    throw error;
  }
}
```

| `code`              | When                                              |
| ------------------- | ------------------------------------------------- |
| `not-found`         | Nothing is at the location                        |
| `permission-denied` | The system does not let the app read or write it  |
| `invalid-uri`       | The location is not a `file://` URI or a path     |
| `not-text`          | `readText` met bytes that are not UTF-8           |
| `failed`            | Anything else; `message` holds the system's words |

## Behavior

- **A write replaces the file** and does not create the directory above it:
  call `makeDirectory` first, which also creates the directories above.
- **`info` returns `null`** when nothing is at the location; reading it
  fails with `not-found`.
- **`remove` deletes a directory with everything in it** and does nothing when
  nothing is there.
- **After an iPhone restarts**, an app that iOS starts in the background
  [before the first unlock](/modules/background-tasks#before-the-first-unlock)
  gets `permission-denied`.
- **`readText` reads UTF-8.** Another encoding fails with `not-text`; read it
  with `readBytes`.
- **A whole file is in memory** while it is read or written. Download or upload a
  large file with [Transfer](/modules/transfer) instead.

- **Save a file's name, not its whole URI.** iOS may move the app's directories when it
  updates the app, so build the URI from `documentDirectory()` each time.

## Write a file again and again

Calls run at the same time. Await one write before you start the next to the
same file, or the older text can land last. A write that the end of the app
cuts off leaves half a file, so write one that must stay whole beside it, and
rename it:

```ts
import { FileSystem } from "@crosstive/file-system";

const draft = FileSystem.documentDirectory() + "draft.txt";

async function save(text: string) {
  await FileSystem.writeText(draft + ".new", text);
  await FileSystem.rename(draft + ".new", draft);
}

await save("Dear Mina,");
```

## Platform notes

- **On the web** the browser stores the files of the document directory, and
  the cache directory lasts as long as the page. An empty directory is gone
  after a reload. A `blob:` URL is not a location: read it with `fetch`.
  Only Transfer, Zip, and Sqlite understand its `file://` URIs. For a picture
  or a sound make a `blob:` URL from `readBytes`.
- **On Android** a `content://` URI is not a location. The modules that hand
  out files copy them and return `file://` URIs.
