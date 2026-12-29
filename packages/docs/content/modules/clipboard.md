---
title: Clipboard
description: Copy and paste text, HTML, and pictures through the system clipboard, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api clipboard
---

```bash
npx crosstive add clipboard
```

```ts
import { Clipboard } from "@crosstive/clipboard";

await Clipboard.setText("ABC-123");
const pasted = await Clipboard.text(); // null when the clipboard holds no text
```

## Setup

Nothing: the clipboard needs no permission and no key in `crosstive.json`.
On Android the module adds a content provider with the authority
`<applicationId>.crosstive.clipboard`, which hands a copied picture to the app
that pastes it.

## What the user sees

Reading the clipboard is visible to the user; finding out what it holds is not.

| Call                             | iOS                                                       | Android                                      | Web                                             |
| -------------------------------- | --------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------- |
| `text`, `html`, `image`          | Asks "Allow Paste?" unless the user copied it in this app | Android 12 and later show a short notice     | The browser asks, or shows its own Paste button |
| `contents`, `onChanged`          | Nothing                                                   | Nothing                                      | See [Platform notes](#platform-notes)           |
| `setText`, `setHtml`, `setImage` | Nothing                                                   | Android 13 and later preview what was copied | Nothing                                         |

So call `contents` to decide whether to show a Paste button, and read only
when the user taps it. On iOS the user can also set the app to "Allow" or
"Deny" pasting from other apps under **Settings > Apps > (your app) > Paste
from Other Apps**; "Deny" makes every read fail with `permission-denied`.

## A Paste button

The button appears while the clipboard holds text, and reads it only when
tapped.

```tsx
import { Clipboard, ClipboardError } from "@crosstive/clipboard";
import { useEffect, useState } from "react";
import { AppState, Button, Text } from "react-native";

export function PasteCode() {
  const [canPaste, setCanPaste] = useState(false);
  const [code, setCode] = useState("");

  useEffect(() => {
    const check = () =>
      Clipboard.contents().then(
        ({ text }) => setCanPaste(text),
        () => setCanPaste(false), // the web without permission
      );
    check();
    // onChanged covers changes while the app is in front; the user copies
    // in other apps, so check again when the app comes back.
    const changed = Clipboard.onChanged(({ text }) => setCanPaste(text));
    const state = AppState.addEventListener("change", (now) => {
      if (now === "active") check();
    });
    return () => {
      changed.remove();
      state.remove();
    };
  }, []);

  const paste = async () => {
    try {
      const text = await Clipboard.text();
      if (text) setCode(text.trim());
    } catch (error) {
      if (!(error instanceof ClipboardError)) throw error;
      // The user tapped "Don't Allow", or the app is not in front.
      if (error.code !== "permission-denied") throw error;
    }
  };

  return (
    <>
      <Text>{code}</Text>
      {canPaste && <Button title="Paste" onPress={paste} />}
    </>
  );
}
```

## Copying

`setText`, `setHtml`, and `setImage` replace what the clipboard holds. Each
takes options:

- **`sensitive: true`** marks a secret, such as a password or a one-time code.
  Android 13 and later hide it in the preview they show. iOS keeps it off the
  user's other devices (Universal Clipboard).
- **`expiresAfterMsIOS`** removes it after that many milliseconds on iOS. Android
  and the web keep it until something else is copied. A negative number fails
  with `invalid-input` on iOS.

```ts
await Clipboard.setText(password, {
  sensitive: true,
  expiresAfterMsIOS: 60_000,
});
```

`setHtml(html, text, options)` puts both forms on the clipboard: an app that
pastes rich text, such as Mail or Google Docs, takes the HTML, and a plain
text field takes `text`.

## Pictures

`setImage(uri, options)` copies the picture of a `file://` URI, such as one
from [ImagePicker](/modules/image-picker). A file that is missing or holds no
picture fails with `unreadable`.

`image()` returns the picture on the clipboard as a PNG file, turned upright,
with its size in pixels, or `null` when there is none. It is written to the
`crosstive-clipboard` folder of the cache directory, which the system may
clear, so upload or move it.

A picture whose longest side is over 4096 pixels comes back scaled down to
4096, so a huge screenshot or photo cannot run the app out of memory. Below
Android 9 it is halved until it fits, so it comes back between 2048 and 4096.
A picture that still cannot be read fails with `failed`.

```ts
const picture = await Clipboard.image();
if (picture) {
  console.log(picture.uri, picture.width, picture.height);
}
```

## Events

`onChanged(listener)` receives what the clipboard holds, the same value as
`contents()`, each time it changes while the app is in front, including when
the app itself copies. It carries no content. Changes made while the app was
in the background are not reported: call `contents()` when the app becomes
active, as the Paste button above does. It never fires on the web.

## Errors

| Code                | When                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `permission-denied` | The user refused the paste prompt or denied pasting in Settings (iOS), the app is not in front (Android 10 and later), or the browser refused |
| `unreadable`        | `setImage` got a file that is missing or holds no picture                                                                                     |
| `invalid-input`     | `expiresAfterMsIOS` is below `0`                                                                                                              |
| `unavailable`       | This browser has no clipboard for pages                                                                                                       |
| `failed`            | The system reported a failure; `message` says what it reported                                                                                |

## Platform notes

- **iOS reads text, HTML, and pictures from other apps' formats.** `text`
  also returns a copied URL. `html` also converts rich text that Notes, Pages,
  or Safari copied as RTF or a web archive. A picture copied in a format other
  than PNG or JPEG is also put on the clipboard as PNG, within 4096 pixels,
  so every app can paste it.
- **Android** reads the clipboard only while the app is in front, from Android
  10; in the background every read fails with `permission-denied`. `setImage` also
  accepts a `content://` URI and copies the file as it is, at full size. The
  copied picture stays in the app's files until the next `setImage` or
  `clear`, so other apps can paste it later.
- **Empty text counts as none**: `text` returns `null` for it on every
  platform.
- **The web** needs a secure context (HTTPS or `localhost`) and a focused
  page. Call `setText`, `setHtml`, and `setImage` from a tap or key press:
  Safari refuses a write at any other time.
  - Reading asks the user. Chromium asks once for the page; Firefox and Safari
    show a Paste button next to the pointer each time.
  - `contents` works only in Chromium after the user let the page read;
    otherwise it rejects with `permission-denied`, because a browser shows the types
    only by reading.
  - `html` returns the HTML the browser cleaned, which may start with a
    `<meta charset>` tag.
  - `image` returns a `blob:` URL; call `URL.revokeObjectURL(uri)` when you no
    longer show it. `setImage` takes a URL the page can fetch (`blob:`,
    `data:`, or `https:`), not a `file://` URI, and copies it as PNG within
    4096 pixels, the only picture format browsers write.
  - `clear` puts empty text on the clipboard, because browsers cannot empty it.
- **Apple TV has no clipboard**: every call rejects with `unavailable`.
