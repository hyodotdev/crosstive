---
title: Print
description: Printing HTML, PDFs, and pictures, and making PDFs from HTML, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api print
---

```bash
npx crosstive add print
```

```ts
import { Print } from "@crosstive/print";

await Print.html("<h1>Receipt</h1><p>2 × Coffee</p>", { name: "Receipt 1042" });
```

## Setup

Nothing. Printing needs no permission and no key. On Android the module brings
AndroidX Activity into the app.

## Print HTML

`html(html, options)` opens the system's print screen, where the user chooses the
printer or saves a PDF.

- **`name`** is the name of the job, and of the PDF the user saves. Without it the
  job has the app's name.
- **`landscape: true`** opens the screen with the page on its side. The user can
  change it on iOS and Android.

Pictures, styles, and fonts the HTML links to are loaded first. Loading that takes
longer than 30 seconds fails with `failed`; a picture that is missing does not.
`@media print` rules apply, and `break-before: page` starts a page.

HTML may show pictures the app stored by their `file://` URI, on the web by their
`blob:` URL. A picture the app is built with, from `require("./logo.png")`, does
not load: write it into the HTML as `<svg>` or as a `data:` URL.

**Scripts in the HTML do not run**, on any platform: put the finished content into
it. **Escape text that people typed** before you put it into HTML. A
`<meta http-equiv="refresh">` is ignored too, and on Android an `<iframe>` with a
`src` stays empty.

## Print a PDF or a picture

```ts
await Print.file(uri, { name: "Ticket" });
```

`uri` is a `file://` URI, on the web a `blob:` or `https://` URL. The module
looks at the content, so the name needs no extension. A picture fills the page
without being cut.

## Make a PDF

`pdf(html, options)` writes a PDF to the cache directory without showing
anything, on iOS and Android:

```ts
import { Platform } from "react-native";
import { Print } from "@crosstive/print";

if (Platform.OS !== "web" && !Platform.isTV) {
  // US Letter with one inch on every side. A4 and half an inch unless set.
  const { uri, pages } = await Print.pdf("<h1>Receipt</h1>", {
    name: "Receipt 1042",
    width: 612,
    height: 792,
    margin: 72,
  });
}
```

People you send the file to see its **`name`**, here `Receipt 1042.pdf`. Without
it the file has the app's name. Lengths are in points, 72 to an inch. The system may clear the cache directory, so
move the file, [share](/modules/sharing) it, or attach it to an
[email](/modules/composer).

On Android each page holds a picture of the page at 216 dots per inch, with its
text on top so that it can be searched and copied. Letters get soft when someone
zooms far in, and links cannot be tapped. On iOS the PDF holds the text itself.

## What the user did

`html` and `file` wait until the print screen closes.

| Returns | When                                                        |
| ------- | ----------------------------------------------------------- |
| `true`  | iOS and Android: the user printed the document, or saved it |
| `false` | iOS and Android: the user closed the screen                 |
| `null`  | The web: a browser does not tell                            |

`true` means that the job is on its way, not that the paper is out.

## A receipt to print

```tsx
import { Print, PrintError } from "@crosstive/print";
import { Alert, Button, Platform } from "react-native";

type Line = { name: string; price: string };

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

const receipt = (lines: Line[]) => `
  <style>
    body { font: 14px system-ui; }
    td:last-child { text-align: right; }
    table { width: 100%; }
  </style>
  <h1>Receipt</h1>
  <table>
    ${lines
      .map(
        ({ name, price }) =>
          `<tr><td>${escape(name)}</td><td>${escape(price)}</td></tr>`,
      )
      .join("")}
  </table>`;

export function PrintReceipt({ lines }: { lines: Line[] }) {
  const print = async () => {
    try {
      await Print.html(receipt(lines), { name: "Receipt" });
    } catch (error) {
      if (!(error instanceof PrintError)) throw error;
      // busy: the print screen is already open.
      if (error.code !== "busy") Alert.alert("Could not print", error.message);
    }
  };
  if (Platform.isTV) return null; // Apple TV has no printing
  return <Button title="Print" onPress={print} />;
}
```

## Errors

Every member rejects with a `PrintError`. A member the platform does not have
rejects with a `CrosstiveError` whose code is `unavailable`.

| Code            | When                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| `unavailable`   | The device or the browser cannot print, or the browser cannot print a PDF                              |
| `busy`          | The print screen is already open, or the app is in the background                                      |
| `unreadable`    | The file is missing, needs a password, or is neither a PDF nor a picture                               |
| `invalid-input` | `pdf`: the margins leave no room, a length is negative, or a side is longer than 14,400 points         |
| `failed`        | The HTML did not load in 30 seconds, or the system reported a failure; `message` says what it reported |

## Platform notes

- **iOS** shows `UIPrintInteractionController`, on an iPad as a popover in the
  middle of the window.
- **Android** opens the system's print screen, where "Save as PDF" is always
  there. `html` prints with the web view's own layout, which reads `@page`.
- **`pdf` on Android ignores `@page`.** `width`, `height`, and `margin` set the
  page; `break-before`, `break-after`, and `break-inside` work. An
  element with `position: fixed` shows on one page only.
- **On the web** call `html` and `file` from a tap or a key press. `file` prints a
  picture from another site even when that site does not let the page read it;
  a PDF needs its permission (CORS). A browser that shows PDFs in a viewer the
  page cannot reach, such as Firefox, fails with `unavailable`; open the file in
  a tab there.
- **`pdf` is not on the web**, where it rejects with `unavailable`: `html` lets the
  user save a PDF.
- **Apple TV** cannot print: every member rejects with `unavailable`.
