---
title: Zip
description: ZIP files made, opened, and read, with passwords and progress, implemented once in Rust for iOS, Android, Apple TV, and the web.
generated: api zip
---

```bash
npx crosstive add zip file-system
```

```ts
import { FileSystem } from "@crosstive/file-system";
import { Zip } from "@crosstive/zip";

const photos = `${FileSystem.documentDirectory()}photos`;
const zip = `${FileSystem.cacheDirectory()}photos.zip`;

await Zip.pack([photos], zip);
await Zip.unpack(zip, `${FileSystem.cacheDirectory()}opened`);
```

It needs no setup and no permission. Files are read and written in parts, so a ZIP file may be
larger than the memory of the device.

## Make a ZIP file

`pack` takes any number of files and directories by their `file://` URI and replaces the file at
`to`. The parts keep their names:

| You pack     | In the ZIP file                      |
| ------------ | ------------------------------------ |
| `…/list.txt` | `list.txt`                           |
| `…/photos`   | `photos/beach.jpg`, `photos/sea.jpg` |
| `…/photos/`  | `beach.jpg`, `sea.jpg`               |

When packing fails, a ZIP file that was at `to` before is still there.

`level` says how hard to compress: `0` only stores, which is right for photos and videos since they
do not get smaller, and `9` is the slowest. It is `6` unless you set it.

## Lock it with a password

```ts
import { FileSystem } from "@crosstive/file-system";
import { Zip } from "@crosstive/zip";

const notes = `${FileSystem.documentDirectory()}notes`;
const zip = `${FileSystem.cacheDirectory()}notes.zip`;
const password = "correct horse battery staple"; // such as from a text field

await Zip.pack([notes], zip, { password });
await Zip.unpack(zip, `${FileSystem.cacheDirectory()}opened`, { password });
```

- **The files are locked with AES-256**, which 7-Zip, WinZip, and Keka open. The unzip of Windows
  Explorer does not.
- **The names of the files are not locked.** Anyone can read them with `list`.
- **A wrong password** rejects with `wrong-password`. Files locked the old way, with ZipCrypto, open
  too.

## Look inside

`list` names everything in the ZIP file without unpacking it, and `read` gives the bytes of one file:

```ts
import { FileSystem } from "@crosstive/file-system";
import { Zip } from "@crosstive/zip";

const zip = `${FileSystem.cacheDirectory()}photos.zip`;

const entries = await Zip.list(zip);
const [first] = entries.filter((entry) => !entry.isDirectory);
if (first !== undefined) {
  const bytes = await Zip.read(zip, first.name);
  console.log(first.name, bytes.byteLength);
}
```

`read` holds the whole file in memory. For a ZIP file from someone else, look at the entry's `size`
first; a file that holds more than its `size` says is `unreadable`.

## Open a ZIP file from someone else

A small ZIP file can hold more than the device has room for. Set `maxBytes`, in bytes, to stop with
`too-large`. This example lets the user pick one:

```bash
npx crosstive add document-picker
```

```ts
import { DocumentPicker } from "@crosstive/document-picker";
import { FileSystem } from "@crosstive/file-system";
import { Zip } from "@crosstive/zip";

const [file] = await DocumentPicker.pick({ types: ["application/zip"] });
if (file !== undefined) {
  await Zip.unpack(file.uri, `${FileSystem.cacheDirectory()}opened`, {
    maxBytes: 200 * 1024 * 1024,
  });
}
```

A name that leads outside `to`, such as `../settings`, rejects with `unreadable`. Links in a ZIP file
are left out.

In a browser, a picked file is a `blob:` URL: write its bytes to a file first, as
[Files](/modules/file-system) shows.

## Show how far it is

```tsx
import { FileSystem } from "@crosstive/file-system";
import { Zip, ZipError } from "@crosstive/zip";
import { useEffect, useState } from "react";
import { Button, Text, View } from "react-native";

const photos = `${FileSystem.documentDirectory()}photos`;
const zip = `${FileSystem.cacheDirectory()}photos.zip`;

export function Backup() {
  const [note, setNote] = useState("");

  useEffect(() => {
    const subscription = Zip.onProgressed(({ bytes, total }) =>
      setNote(`${Math.round((bytes / total) * 100)} %`),
    );
    return () => subscription.remove();
  }, []);

  const backUp = async () => {
    try {
      await Zip.pack([photos], zip);
      setNote("Done");
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      setNote(error.code === "not-found" ? "No photos yet" : error.message);
    }
  };

  return (
    <View>
      <Button title="Back up" onPress={backUp} />
      <Text>{note}</Text>
    </View>
  );
}
```

`uri` in the event is the ZIP file as you gave it, for an app that packs two at once.

## Errors

Every call rejects with a `ZipError`.

| Code                | When                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `not-found`         | Nothing is at the URI, or the ZIP file has no file with that name                                       |
| `unreadable`        | It is not a ZIP file, is damaged, or was compressed with something other than Deflate                   |
| `wrong-password`    | The files need a password, and it is missing or wrong                                                   |
| `too-large`         | The files are larger than `maxBytes`                                                                    |
| `invalid-input`     | It is not a `file://` URI or an absolute path                                                           |
| `permission-denied` | The app may not read or write there                                                                     |
| `failed`            | Something else, such as a full disk or two files with one name; `message` says what the system reported |

What `unpack` wrote before it failed stays. Unpack into a new directory and remove it when that
happens.

## Platform notes

- **All platforms** run the same Rust code and write the same file. ZIP files over 4 GB work.
- **The web** has the files of [FileSystem](/modules/file-system), which are in memory. The page does
  not answer while a large ZIP file is packed, and `onProgressed` arrives at the end.
