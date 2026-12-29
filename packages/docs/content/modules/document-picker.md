---
title: DocumentPicker
description: Files and documents chosen or saved with the system's file browser, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api document-picker
---

```bash
npx crosstive add document-picker
```

```ts
import { DocumentPicker } from "@crosstive/document-picker";

const files = await DocumentPicker.pick({ types: ["application/pdf"] });
// [] when the user closed the browser, else [{ uri, name, size, mimeType, modifiedAt }]
```

## Setup

Nothing: no permission and no key. The user chooses each file in the system's
own browser (Files on iOS, the documents UI on Android, the browser's file
dialog on the web), which gives the app access to that file only.

- **iOS** shows every location the Files app has, such as iCloud Drive and
  Google Drive, when their apps are installed.
- **The web** opens the dialog only right after a tap or a key press, so call
  `pick` from a press handler, never on page load.

## Pick a PDF and upload it

By default each file is copied into the app's cache, and `uri` is a
`file://` URI that React Native's `fetch` reads. A form upload sends it as
`{ uri, name, type }`; on the web `uri` is a `blob:` URL, which becomes a
`File` first.

```tsx
import {
  DocumentPicker,
  DocumentPickerError,
} from "@crosstive/document-picker";
import { Alert, Button, Platform } from "react-native";

export function UploadContract({ endpoint }: { endpoint: string }) {
  const upload = async () => {
    try {
      const [pdf] = await DocumentPicker.pick({ types: ["application/pdf"] });
      if (pdf === undefined) return; // The user closed the browser.

      const form = new FormData();
      const type = pdf.mimeType ?? "application/pdf";
      if (Platform.OS === "web") {
        const blob = await (await fetch(pdf.uri)).blob();
        form.append("file", new File([blob], pdf.name, { type }));
      } else {
        form.append("file", { uri: pdf.uri, name: pdf.name, type });
      }
      const response = await fetch(endpoint, { method: "POST", body: form });
      if (!response.ok)
        throw new Error(`The server answered ${response.status}.`);
      Alert.alert("Uploaded", pdf.name);
    } catch (error) {
      if (error instanceof DocumentPickerError && error.code === "busy") return;
      Alert.alert("Upload failed", String(error));
    }
  };
  return <Button title="Upload a contract" onPress={upload} />;
}
```

Leave `Content-Type` unset: `fetch` writes it with the form's boundary.

## Pick several images

`multiple: true` lets the user choose any number; a wildcard such as
`image/*` offers every file of that kind.

```ts
import { DocumentPicker } from "@crosstive/document-picker";

const images = await DocumentPicker.pick({
  types: ["image/*"],
  multiple: true,
});
const total = images.reduce((sum, image) => sum + (image.size ?? 0), 0);
console.log(`${images.length} images, ${total} bytes`);
```

`types` takes MIME types without parameters (`application/pdf`, not `pdf`
or `.pdf`) and these wildcards: `image/*`, `video/*`, `audio/*`, `text/*`,
`font/*`, `model/*`, `application/*`, and `*/*`. Anything else is
`invalid-input`. Without `types`, every file can be chosen.

## Read a picked text file

[`@crosstive/file-system`](/modules/file-system) reads the copy, since it is a
`file://` URI. On the web, `fetch` reads the `blob:` URL.

This example also uses [FileSystem](/modules/file-system).

```bash
npx crosstive add file-system
```

```ts
import { DocumentPicker } from "@crosstive/document-picker";
import { FileSystem } from "@crosstive/file-system";
import { Platform } from "react-native";

export async function importNotes(): Promise<string | null> {
  const [file] = await DocumentPicker.pick({
    types: ["text/plain", "text/markdown"],
  });
  if (file === undefined) return null;
  return Platform.OS === "web"
    ? (await fetch(file.uri)).text()
    : FileSystem.readText(file.uri);
}
```

A copy lasts until the next `pick` that returns files, which removes it, or
until the system clears the cache. Copy what the app keeps with
`FileSystem.copy` into `FileSystem.documentDirectory()`.

## Save a file to Files or Drive

`save` shows the browser for a place to put a copy of a `file://` file the
app made, and returns whether the user saved it. It works on iOS and Android.

```ts
import { DocumentPicker } from "@crosstive/document-picker";
import { FileSystem } from "@crosstive/file-system";
import { Platform } from "react-native";

export async function exportCsv(rows: string[][]): Promise<boolean> {
  // Only iPhone, iPad, and Android have a place to save to.
  if (Platform.OS === "web" || Platform.isTV) return false;
  const uri = `${FileSystem.cacheDirectory()}export.csv`;
  await FileSystem.writeText(uri, rows.map((row) => row.join(",")).join("\n"));
  return DocumentPicker.save(uri, {
    name: "Orders 2026-12",
    mimeType: "text/csv",
  });
}
```

`name` is the name the browser offers. When it has no extension that the system
knows, the one for `mimeType` is added: `Orders 2026-12.csv`, and `Report 1.2.pdf`
for a PDF named `Report 1.2`, which Android adds only when it saves. Without `mimeType`, the file at `uri`
tells the type. The user can still change the name. On Android, a write that
fails deletes the half-written document and rejects with `failed`.

## Without a copy

`copy: false` skips the copy, which saves time and space for large files, and
returns the system's own URI.

| Platform | `uri`                       | How long the app can read it                                                                                    |
| -------- | --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| iOS      | `file://` outside the app   | Until the next `pick`, a reload of the JavaScript, or the app quits                                             |
| Android  | `content://`                | Across restarts when the provider allows it; Android keeps the 512 newest of these per app and drops older ones |
| Web      | `blob:`, the same as a copy | Until the next `pick` or the page closes                                                                        |

`FileSystem.readText` reads only `file://` URIs, and a `content://` URI works
with `fetch` and form uploads but not with it. Keep the default when the app
reads the file later or hands it to another module.

## Errors

`pick` and `save` reject with a `DocumentPickerError`. Closing the browser is
not an error: `pick` returns `[]` and `save` returns `false`.

| Code            | When                                                                                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-input` | A type is not a MIME type or a supported wildcard, iOS does not know the MIME type, or the `uri` of `save` is not a `file://` URI; `message` says which   |
| `unreadable`    | The file of `save` is missing, or is a folder                                                                                                             |
| `busy`          | A browser is already open, or the app is in the background or has no screen to show it on                                                                 |
| `unavailable`   | Android has no app that opens documents; on the web, the call did not follow a tap or a key press, or the page is in a frame that may not open the dialog |
| `failed`        | Copying or saving the file failed, such as when the device is full or a cloud file could not be downloaded; `message` has the system's reason             |

On the web, `save` rejects with the `CrosstiveError` code `unavailable`.

## Platform notes

- **Apple TV** has no file browser: every call rejects with `unavailable`.
- **`modifiedAt`** is when the original file last changed, in milliseconds
  since 1970, also for a copy. It is `null` when the system does not tell,
  which on Android depends on the app that holds the file.
- **iOS** uses `UIDocumentPickerViewController`. A MIME type iOS has no file
  type for, such as a vendor type no installed app declares, is
  `invalid-input`; Android and the web accept it. `mimeType` is the one iOS
  derives from the file's type, and `size` is set for files but `null` for
  document packages, such as a Pages document.
- **Android** uses the Storage Access Framework, the system's open and create
  document screens. `name` and `size` are what the provider reports;
  a copied file's name has `/`, `\`, and control characters replaced, and gets
  an extension from its type when it has none. If Android destroys the
  activity while the browser is open, the choice is lost and the call rejects
  with `failed`.
- **The web** uses `showOpenFilePicker` in Chromium browsers and a file input
  elsewhere. `size` is always set; `mimeType` is `null` when the browser
  cannot tell. Each pick that returns files frees the previous pick's `blob:`
  URLs.
- **A reload of the JavaScript** ends iOS's access to files picked with
  `copy: false`. Copies stay until the next pick.
