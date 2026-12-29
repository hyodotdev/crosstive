---
title: DocumentScanner
description: The system's document scanner, with pages as pictures and a PDF, implemented in Swift and Kotlin.
generated: api document-scanner
---

```bash
npx crosstive add document-scanner
```

```ts
import { DocumentScanner } from "@crosstive/document-scanner";

const document = await DocumentScanner.scan({ pdf: true });
if (document !== null) {
  console.log(document.pages.length, document.pdfUri);
}
```

The user holds the phone over the paper. The system's scanner finds the edges,
takes the picture, straightens it, and removes shadows, and the user can turn,
crop, and delete pages before they finish.

## Setup

On iOS, say in `crosstive.json` why the app uses the camera:

```json
{
  "ios": {
    "infoPlist": {
      "NSCameraUsageDescription": "Scan letters and receipts."
    }
  }
}
```

`scan` asks for the camera itself. Android needs neither a text nor a permission:
Google Play services shows the scanner, and downloads it the first time a device
uses it.

## Scan

`scan(options)` opens the scanner and returns what the user scanned, or `null` when
they left without a page.

| Option           | What it does                                                                  |
| ---------------- | ----------------------------------------------------------------------------- |
| `pdf`            | Also makes one PDF of all pages                                               |
| `pageLimit`      | The most pages to return. iOS lets the user scan more and leaves out the rest |
| `galleryAndroid` | Lets the user take a page from their photos too. iOS never offers it          |

`pages` holds a JPEG for each page, in order, with its `width` and `height` in
pixels.

**Move the files your app keeps.** They are in the cache directory, which the system
may clear. [File system](/modules/file-system) moves them,
[Sharing](/modules/sharing) sends them, and
[Text recognition](/modules/text-recognition) reads what they say.

## Whether a device can scan

`isAvailable()` tells it without opening anything, so that a button can stay away. It is
`false` on the iOS simulator, on an Android device without Google Play services, and
on one with less than 1.7 GB of memory.

## Scan a letter and show it

```tsx
import {
  DocumentScanner,
  DocumentScannerError,
  type ScannedPage,
} from "@crosstive/document-scanner";
import { useState } from "react";
import { Alert, Button, Image, ScrollView } from "react-native";

export function Letter() {
  const [pages, setPages] = useState<ScannedPage[]>([]);

  const scan = async () => {
    try {
      const document = await DocumentScanner.scan();
      if (document !== null) setPages(document.pages);
    } catch (error) {
      if (!(error instanceof DocumentScannerError)) throw error;
      if (error.code === "permission-denied") {
        Alert.alert("Allow the camera in Settings");
      } else if (error.code === "unavailable") {
        Alert.alert("This device cannot scan");
      } else {
        Alert.alert("The scan did not work", error.message);
      }
    }
  };

  return (
    <ScrollView>
      <Button title="Scan" onPress={scan} />
      {pages.map(({ uri, width, height }) => (
        <Image
          key={uri}
          source={{ uri }}
          style={{ width: "100%", aspectRatio: width / height }}
        />
      ))}
    </ScrollView>
  );
}
```

## Errors

`scan` rejects with a `DocumentScannerError`.

| Code                | When                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `permission-denied` | iOS: the user does not allow the app to use the camera                                    |
| `unavailable`       | This device cannot scan: `isAvailable()` is `false`                                       |
| `busy`              | The scanner is already open, or the app is not on screen                                  |
| `failed`            | The scanner failed, or a page could not be saved; `message` says what the system reported |

On Android without a connection the first scan fails with `failed`, since the scanner
is not on the device yet.

## Platform notes

- **iOS** shows VisionKit's `VNDocumentCameraViewController`. The simulator has no
  camera, so try it on a device.
- **Android** shows the ML Kit document scanner of Google Play services, which adds
  about 300 KB to the app. If Android destroys the app's activity while the scanner is
  open, the pages are lost and `scan` rejects with `failed`. If it ends the app, the app
  starts anew without them.
- **Apple TV and the web** have no scanner: every member rejects with a
  `CrosstiveError` whose code is `unavailable`.
