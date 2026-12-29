---
title: Pdf
description: PDF files shown in the app, read as text, and saved as pictures, on iOS, Android, and the web.
generated: api pdf
---

```bash
npx crosstive add pdf
```

```tsx
import { PdfView } from "@crosstive/pdf";

export function Contract() {
  return <PdfView style={{ flex: 1 }} uri="https://example.com/contract.pdf" />;
}
```

The pages are below each other, as wide as the view. The user scrolls them, and zooms with two
fingers. The view needs a size in its `style`.

It is PDFKit on iOS, Android's own `PdfRenderer`, and pdf.js on the web, so it adds no PDF library to
an iOS or Android app. To make a PDF, use [Print](/modules/print).

## Which file

`uri` is one of these:

- **An `https://` URL.** The file loads each time the view opens it. To keep it on the device, to send a
  sign-in with the request, or to show how far it is, download it with
  [Transfer](/modules/transfer) and show the file.
- **A `file://` URI**, such as a file of [Files](/modules/file-system) or one the user chose with
  [DocumentPicker](/modules/document-picker).
- **A file bundled with the app**: `assetUri(require("./guide.pdf"))`, with the `assetUri` of
  [Image](/modules/image#a-picture-of-the-app).

On the web it is an `https://` or a `blob:` URL. A PDF on another site needs that site's
`Access-Control-Allow-Origin`.

## Show the page, and jump to one

```tsx
import { PdfView, type PdfViewHandle } from "@crosstive/pdf";
import { useRef, useState } from "react";
import { Button, Text, View } from "react-native";

export function Manual({ uri }: { uri: string }) {
  const view = useRef<PdfViewHandle>(null);
  const [place, setPlace] = useState("");

  return (
    <View style={{ flex: 1 }}>
      <PdfView
        ref={view}
        style={{ flex: 1 }}
        uri={uri}
        onPageChanged={({ page, pageCount }) =>
          setPlace(`${page + 1} of ${pageCount}`)
        }
      />
      <Text>{place}</Text>
      <Button title="Contents" onPress={() => view.current?.goToPage(1)} />
    </View>
  );
}
```

**The first page is `0`** everywhere in this module. `initialPage` is the one to begin with, for a user who
comes back to a file.

## Links

A link to a page of the file goes there. A link to a website arrives at `onLinkPressed`, and the app
decides what to do with it:

```bash
npx crosstive add web-browser
```

```tsx
import { PdfView } from "@crosstive/pdf";
import { WebBrowser } from "@crosstive/web-browser";

export function Brochure({ uri }: { uri: string }) {
  return (
    <PdfView
      style={{ flex: 1 }}
      uri={uri}
      onLinkPressed={({ url }) => {
        if (url.startsWith("https://")) WebBrowser.open(url);
      }}
    />
  );
}
```

## Files with a password

A locked file arrives at `onFailed` as `wrong-password`, with no password and with a wrong one:

```tsx
import { PdfView } from "@crosstive/pdf";
import { useState } from "react";
import { TextInput, View } from "react-native";

export function Payslip({ uri }: { uri: string }) {
  const [password, setPassword] = useState<string>();
  const [isLocked, setLocked] = useState(false);

  return (
    <View style={{ flex: 1 }}>
      {isLocked && (
        <TextInput
          secureTextEntry
          placeholder="Password"
          onSubmitEditing={({ nativeEvent }) => setPassword(nativeEvent.text)}
        />
      )}
      <PdfView
        style={{ flex: 1 }}
        uri={uri}
        password={password}
        onLoaded={() => setLocked(false)}
        onFailed={({ reason }) => setLocked(reason === "wrong-password")}
      />
    </View>
  );
}
```

`reason` is also `not-found` for a file that is not there, `network` when the server
cannot be reached, `unreadable` for one that is no PDF or is damaged, and `unavailable`
for a locked file on an [Android version](#platform-notes) that cannot open it.

## Without a view

```ts
import { Pdf } from "@crosstive/pdf";

async function preview(uri: string) {
  const { pageCount, title } = await Pdf.info(uri);
  const cover = await Pdf.render(uri, 0, { maxSize: 400 });
  return { pageCount, title, picture: cover.uri };
}
```

`render` saves the page as a PNG on white, whose longest side is `maxSize` pixels, 16384 at most. It lies
in the cache directory, which the system may empty.

`text` reads one page, for a search or a summary:

```ts
import { Pdf } from "@crosstive/pdf";

async function pagesWith(word: string, uri: string) {
  const { pageCount } = await Pdf.info(uri);
  const found: number[] = [];
  for (let page = 0; page < pageCount; page++) {
    if ((await Pdf.text(uri, page)).includes(word)) found.push(page);
  }
  return found;
}
```

A scanned page has no text. Save it with `render` and read the picture with
[TextRecognition](/modules/text-recognition).

## Errors

The three functions reject with a `PdfError`.

| Code             | When                                                                         |
| ---------------- | ---------------------------------------------------------------------------- |
| `not-found`      | There is no such file, or the app may not read it                            |
| `network`        | The server cannot be reached                                                 |
| `wrong-password` | The file needs a password, and it is missing or wrong                        |
| `unreadable`     | It is not a PDF, or it is damaged                                            |
| `invalid-input`  | The file has fewer pages                                                     |
| `unavailable`    | This Android version cannot read text or locked files                        |
| `failed`         | Something else, such as a full disk; `message` says what the system reported |

## Platform notes

- **Android** reads text, follows links, and opens locked files from Android 15 on, and on Android 12
  to 14 with a current Google Play system update. Other versions show the pages only: `text` rejects
  with `unavailable`, and links do nothing.
- **iOS and the web** let the user select text. Android does not. Its screen reader reads the page
  that shows, where the version reads text, and scrolls page by page. It does not find the links.
- **`title` and `author`** are `null` on Android, which does not tell them.
- **The web** loads pdf.js with the first file, about 550 kB compressed. A file whose text needs
  characters or fonts it does not carry loads more.
- **Large files** open without filling the memory: only the pages near the screen are drawn.
