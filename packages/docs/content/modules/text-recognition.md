---
title: TextRecognition
description: Reading the text in photos and scans on the device, line by line with its place, implemented in Swift and Kotlin.
generated: api text-recognition
---

```bash
npx crosstive add text-recognition
```

```ts
import { TextRecognition } from "@crosstive/text-recognition";

const uri = "file:///path/to/photo.jpg"; // such as from an image picker
const { text, lines } = await TextRecognition.read(uri);
```

The picture stays on the device: nothing is sent to a server.

## Setup

Nothing. It needs no permission and no key. On Android, Google Play services
downloads the reader for a script the first time an app on the device uses it, about
a megabyte for Latin letters and a few for the others. The first `read` waits for it.

## Read a picture

`uri` is a `file://` URI, or a `content://` one on Android.

- **`text`** is everything the picture says, with a line break between lines. It is empty
  when the picture has no text.
- **`lines`** holds each line with its `text`, its `frame`, and its `confidence` from `0`
  to `1`.

Columns can come one after the other, such as all dishes of a menu and then all prices.
Put them together by `frame.y`.

`frame` is in pixels of the picture the way up it is shown, from its top left corner. To
draw it over the picture on screen, multiply it by the width on screen divided by the
width of the picture.

## Languages

Without a setting it reads the languages the device is set to. Name the languages when
the text is in another one, the likeliest first:

```ts
import { TextRecognition } from "@crosstive/text-recognition";

const uri = "file:///path/to/menu.jpg";
const { text } = await TextRecognition.read(uri, { languages: ["ja", "en"] });
```

`languages()` lists the ones this device reads. `ja` and `ja-JP` both work.

- **iOS** reads all the languages you name in one picture. The list grows with the
  version of iOS.
- **Android** reads one script beside Latin letters: the first one you name out of Chinese,
  Devanagari (Hindi, Marathi, Nepali), Japanese, and Korean. For a picture with Korean
  and Japanese, read it twice.

## Copy a line out of a photo

```tsx
import {
  type RecognizedText,
  TextRecognition,
  TextRecognitionError,
} from "@crosstive/text-recognition";
import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";

type Photo = { uri: string; width: number; height: number };

export function ReadPhoto({ photo }: { photo: Photo }) {
  const [found, setFound] = useState<RecognizedText | null>(null);
  const [width, setWidth] = useState(0);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let isShown = true; // `false` once another photo took its place
    setFound(null);
    setProblem("");
    TextRecognition.read(photo.uri).then(
      (text) => isShown && setFound(text),
      (error) => {
        if (!(error instanceof TextRecognitionError)) throw error;
        if (isShown) setProblem(error.message);
      },
    );
    return () => {
      isShown = false;
    };
  }, [photo.uri]);

  const scale = width / photo.width;
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Image
        source={{ uri: photo.uri }}
        style={{ width: "100%", aspectRatio: photo.width / photo.height }}
      />
      {found?.lines.map(({ text, frame }, index) => (
        <Text
          key={index}
          selectable
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{
            position: "absolute",
            left: frame.x * scale,
            top: frame.y * scale,
            width: frame.width * scale,
            height: frame.height * scale,
            backgroundColor: "white",
          }}
        >
          {text}
        </Text>
      ))}
      {problem !== "" && <Text>{problem}</Text>}
    </View>
  );
}
```

## Errors

`read` rejects with a `TextRecognitionError`.

| Code                   | When                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `unreadable`           | There is no picture at the URI, or the app may not open it                |
| `unsupported-language` | None of the languages is one of `languages()`                             |
| `unavailable`          | Android: the device has no Google Play services, which bring the reader   |
| `network`              | Android: the reader is not on the device yet, and could not be downloaded |
| `failed`               | Reading failed; `message` says what the system reported                   |

## Platform notes

- **iOS and Apple TV** use the system's Vision framework, which is part of the system.
- **Android** uses ML Kit through Google Play services. A device without them rejects with
  `unavailable`.
- **A large picture** is made smaller before it is read, to 4,096 pixels on its longer
  side. Android before 9 can only halve it, until it fits. The frames are still in pixels
  of the picture you gave.
- **The web** has no text reader: every member rejects with a `CrosstiveError` whose
  code is `unavailable`.
