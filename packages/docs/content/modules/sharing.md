---
title: Sharing
description: The system's share sheet with text, a link, or files, implemented in Swift and Kotlin, and in TypeScript on the web with the Web Share API.
generated: api sharing
---

```bash
npx crosstive add sharing
```

```ts
import { Sharing } from "@crosstive/sharing";

const { completed, target } = await Sharing.share({
  text: "Our picnic is on Saturday",
  url: "https://example.com/picnic",
  title: "Picnic",
});
// completed: false when the user closed the sheet
```

## Setup

Nothing. Sharing needs no permission and no key. On Android the module adds a
read-only content provider and a broadcast receiver to the app's manifest,
neither of which other apps can open, and brings AndroidX Activity and Core
into the app.

## What you can share

Set at least one of `text`, `url`, and `files`; an empty string or list counts
as unset.

- **`text`** is a message, such as the body of a post.
- **`url`** is a link with a scheme, such as `https://`. Messages and most
  chat apps show its preview.
- **`files`** are `file://` URIs, such as a photo `ImagePicker` returned or a
  file you wrote under `FileSystem`'s directories. On the web they are URLs the
  page can fetch: `blob:`, as `ImagePicker` returns there, `data:`, or
  `https:`.
- **`mimeType`** is the type of the files, such as `application/pdf`, for a
  file whose name has no extension that tells it. On Android it also decides
  which apps the sheet offers.
- **`title`** is the subject of an email, the header of the sheet on iOS, and
  the title above the sheet on Android.
- **`anchor`** is where the sheet points on an iPad; see below.

`canShare(content)` answers whether `share` would accept the content: `false`
when it is empty, a file is missing, `url` is not a URL, or `mimeType` is not
a MIME type. On iOS and Android
it is otherwise `true`; a browser may share text and not files.

## What `share` returns

`share` waits until the sheet closes and returns `{completed, target}`.

| Platform | `completed: true`                                                        | `target`                                                                                                      |
| -------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| iOS      | The user chose an app or action and it finished, such as a sent message  | The activity type, such as `com.apple.UIKit.activity.Message` or an extension's bundle ID; `null` when closed |
| Android  | The user chose an app; Android does not say whether they went on to send | The chosen component, `<package>/<activity class>`, such as `com.example.chat/com.example.chat.ShareActivity` |
| Web      | The browser's sheet finished; it does not name the app                   | Always `null`                                                                                                 |

On iOS, choosing Mail and then cancelling the email returns
`completed: false` with `target` set to the Mail activity. On Android 15 and
later, in an app that targets Android 15 or later as a new Crosstive app does,
the sheet's Copy and Edit actions return `completed: true` with
`target: null`. Below that they return `completed: false`.

## Share a link

```tsx
import { Sharing, SharingError } from "@crosstive/sharing";
import { Alert, Button, Platform } from "react-native";

export function ShareArticle({ url, title }: { url: string; title: string }) {
  const share = async () => {
    try {
      const { completed } = await Sharing.share({ url, title });
      if (completed) Alert.alert("Thanks for sharing");
    } catch (error) {
      if (!(error instanceof SharingError)) throw error;
      // busy: a sheet is already open, or the app is not in front.
      if (error.code !== "busy") Alert.alert("Could not share", error.message);
    }
  };
  if (Platform.isTV) return null; // Apple TV has no share sheet
  return <Button title="Share" onPress={share} />;
}
```

## Share a picture another module returned

`ImagePicker` returns a `file://` copy of the photo, which `share` takes as it
is.

This example also uses [ImagePicker](/modules/image-picker). It
[needs two texts](/modules/image-picker#setup) in `crosstive.json`.

```bash
npx crosstive add image-picker
```

```tsx
import { ImagePicker } from "@crosstive/image-picker";
import { Sharing } from "@crosstive/sharing";
import { Alert, Button } from "react-native";

export function SharePhoto() {
  const pickAndShare = async () => {
    try {
      const [photo] = await ImagePicker.pick("images", 1);
      if (!photo) return; // the user closed the picker
      await Sharing.share({ files: [photo.uri], text: "From our trip" });
    } catch (error) {
      Alert.alert("Not shared", String(error));
    }
  };
  return <Button title="Share a photo" onPress={pickAndShare} />;
}
```

On the web, let a second button call `share`: the picker uses up the tap that a
browser asks for.

## Share a file whose name has no extension

A PDF your app downloaded or generated under a name like `invoice-1042` needs
`mimeType`, or apps cannot tell what it is:

This example also uses [FileSystem](/modules/file-system).

```bash
npx crosstive add file-system
```

```ts
import { FileSystem } from "@crosstive/file-system";
import { Sharing } from "@crosstive/sharing";

const pdf = `${FileSystem.cacheDirectory()}invoice-1042`;
await FileSystem.writeBytes(
  pdf,
  await (await fetch("https://example.com/invoices/1042")).arrayBuffer(),
);
await Sharing.share({
  files: [pdf],
  mimeType: "application/pdf",
  title: "Invoice 1042",
});
```

The receiving app gets `invoice-1042.pdf` on iOS, and a file of type
`application/pdf` on Android and the web. A file whose extension already gives its
type keeps that type.

## Point the sheet at a button on iPad

An iPad shows the sheet as a popover. Without `anchor` it sits in the middle
of the window with no arrow. Pass the button's frame in window points, which
`measureInWindow` gives:

```tsx
import { Sharing, SharingError } from "@crosstive/sharing";
import { useRef } from "react";
import {
  Alert,
  Platform,
  Pressable,
  Text,
  type HostInstance,
} from "react-native";

export function ShareButton({ url }: { url: string }) {
  const button = useRef<HostInstance>(null);
  const share = () => {
    button.current?.measureInWindow(async (x, y, width, height) => {
      try {
        await Sharing.share({ url, anchor: { x, y, width, height } });
      } catch (error) {
        if (!(error instanceof SharingError)) throw error;
        // busy: a sheet is already open, or the app is not in front.
        if (error.code !== "busy")
          Alert.alert("Could not share", error.message);
      }
    });
  };
  if (Platform.isTV) return null; // Apple TV has no share sheet
  return (
    <Pressable ref={button} onPress={share}>
      <Text>Share</Text>
    </Pressable>
  );
}
```

iPhone, Android, and the web ignore `anchor`.

## Errors

`share` rejects with a `SharingError`; `canShare` never rejects on iOS,
Android, or the web.

| Code              | When                                                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-content` | Nothing to share, a file that is missing or is a folder, a file that is not a `file://` URI, a `url` that is not a URL, or a `mimeType` that is not a MIME type; `message` says which |
| `busy`            | A share sheet is already open, the app is in the background, or another screen is still closing                                                                                       |
| `unavailable`     | The browser has no Web Share API, or cannot share this content, such as files in a desktop browser                                                                                    |
| `failed`          | The system reported a failure, such as a file that could not be copied on Android; `message` says what it reported                                                                    |

## Platform notes

- **iOS** shows `UIActivityViewController` over the top screen of the app.
  Apps receive `text`, then `url`, then the files.
- **Android** opens the system's chooser with a send intent, and puts `url`
  on its own line after `text`, since Android has one text field. Each file is copied to the
  app's cache directory and served through the module's read-only provider to
  the app the user chooses, which may read it after the sheet closes. The next
  `share` removes the previous copies. The MIME type comes from the file
  extensions: their common type, such as `image/*` for a JPEG and a PNG, or
  `*/*`.
- **The web** needs a tap or a key press right before `share`: browsers open
  the sheet at no other time, and reject with `failed` otherwise. Fetching
  large `https:` files first can use up that moment. Chrome on Android and
  Safari share files; most desktop browsers share text and links only, which
  `canShare` tells.
- **Apple TV** has no share sheet: both members reject with `unavailable`.
- **A reload of the JavaScript** leaves an open sheet on screen; a `share`
  from the new JavaScript fails with `busy` until the user closes it.
