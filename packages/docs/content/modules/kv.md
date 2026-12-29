---
title: Kv
description: Persistent key-value storage with synchronous reads, implemented once in Rust.
generated: api kv
---

```bash
npx crosstive add kv
```

```ts
import { Kv, KvError } from "@crosstive/kv";

Kv.set("token", "abc");
Kv.get("token"); // "abc"
Kv.get("missing"); // null
Kv.remove("token"); // true
```

Reads and writes are synchronous, so a stored value is available during the
first render. To count the app's launches, run this once, at the top of a
file that `App.tsx` imports, not inside a component, which runs it on every
render:

```ts
// launches.ts, beside App.tsx
import { Kv } from "@crosstive/kv";

export const launches = Number(Kv.get("launches") ?? 0) + 1;
Kv.set("launches", String(launches));
```

A reload during development runs it again. On the web, catch the error a
[second tab](#platform-notes) throws, or that tab does not start. An app whose
[pages are drawn in advance](/guides/web#write-pages-a-server-can-draw) reads in an effect instead, since a
server has no store.

A write does not render a component again. Keep what a screen shows in state,
and store it when it changes.

## Behavior

- **Everything is in memory.** The store loads its file on first use, so a
  read never touches the disk. Use it for settings and small state, not for
  megabytes of data.
- **Writes survive the app being killed.** Each write is appended to the file
  before the call returns. It is not synced to the disk one write at a time,
  so a power loss can drop the most recent writes. `Kv.compact` syncs.
- **The file grows until it is compacted.** A replaced or removed value stays
  in the file. The store compacts itself when it opens a file that is mostly
  stale; call `Kv.compact` to do it earlier.
- **`Kv.clear` recovers a corrupted store.** It starts a new file without
  reading the old one.
- **Values are strings.** Serialize anything else yourself, for example with
  `JSON.stringify`.

## Handling errors

```ts
try {
  Kv.keys();
} catch (error) {
  if (error instanceof KvError) {
    console.log(error.code); // "failed" or "unreadable"
  }
}
```

## Platform notes

The same Rust code runs on iOS, Android, Apple TV, and the web. On iOS and
Android the file lives in the app's data directory, so it is removed when the
app is uninstalled and is not shared with other apps.

Apple TV gives an app no persistent storage, so there the file lives in the
app's caches, which tvOS may clear while the app is not running. Keep only
what the app can fetch or rebuild.

An iPhone that restarted can start the app in the background
[before the first unlock](/modules/background-tasks#before-the-first-unlock),
where every member throws `failed`. If your app runs there, such as for a push, catch
the error, also around a read at the top of a file.

On the web the file is kept in the browser's IndexedDB and stored shortly after
each write. The tab opened last holds it; an earlier tab loads again when the
user returns to it. A browser that allows no storage, as some private windows
do, keeps the values until the page closes.
