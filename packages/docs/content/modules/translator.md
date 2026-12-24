---
title: Translator
description: Translation and language detection on the device, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api translator
---

```bash
npx crosstive add translator
```

```ts
import { Translator } from "@crosstive/translator";

await Translator.translate("Where is the harbor?", { to: "ko" });
// "항구는 어디에 있나요?"
```

The text stays on the device. A language is downloaded once, about 30 MB on Android,
and then works without a connection.

## Setup

Nothing. It needs no permission and no key.

**On Android, credit Google where you show a translation.** ML Kit's
[usage guidelines](https://developers.google.com/ml-kit/language/translation/translation-terms)
ask for it, and allow phones, tablets, and computers, not cars and TVs.

## Translate

`translate(text, options)` returns the translation.

- **`to`** is the language you want, as a tag such as `ko` or `pt-BR`. Without it, it is
  the language of the device.
- **`from`** is the language of the text. Without it, the module finds it from the text.
  Name it for a word or two, which is too little to tell.

A text that is in the language already comes back as it is, so you can pass what people
wrote without looking first.

`translateAll(texts, options)` translates a list, such as the messages of a chat, in one
go. All of its texts are in one language:

```ts
import { Translator } from "@crosstive/translator";

const [title, body] = await Translator.translateAll(
  ["Flat white", "Two shots with steamed milk"],
  { from: "en", to: "ja" },
);
```

## Download before it is needed

The first translation between two languages waits for the download. To let the user do
that when it suits them, ask first and offer it:

```tsx
import {
  Translator,
  type TranslatorAvailability,
  TranslatorError,
} from "@crosstive/translator";
import { useEffect, useState } from "react";
import { Button, Text } from "react-native";

export function KoreanDownload() {
  const [state, setState] = useState<TranslatorAvailability>();

  useEffect(() => {
    Translator.availability("en", "ko").then(setState);
  }, []);

  const download = async () => {
    setState("downloading");
    try {
      await Translator.prepare("en", "ko");
      setState("available");
    } catch (error) {
      if (!(error instanceof TranslatorError)) throw error;
      setState("downloadable"); // the user refused, or there is no connection
    }
  };

  if (state === "unsupported") return null;
  if (state === "available") return <Text>Korean is on this device</Text>;
  return (
    <Button
      title={state === "downloading" ? "Downloading…" : "Download Korean"}
      disabled={state !== "downloadable"}
      onPress={download}
    />
  );
}
```

`prepare` downloads for as long as it takes. iOS shows its own sheet, where the user
chooses to download. A browser downloads only when `prepare` or `translate` runs from
something the user pressed. Without `from` it may first download what tells languages
apart, and then needs a second press, so pass `from` where you know it.

On Android your app also deletes what it no longer needs:

```ts
import { Platform } from "react-native";
import { Translator } from "@crosstive/translator";

if (Platform.OS === "android") {
  await Translator.removeAndroid("ko");
}
```

On iOS the languages belong to the system, and the user deletes them in Settings.

## Find the language of a text

```ts
import { Translator } from "@crosstive/translator";

const [guess] = await Translator.identify("Où est le port ?");
if (guess !== undefined) {
  console.log(guess.language, guess.confidence); // "fr" 0.99
}
```

The list has the likeliest language first and is empty when the text says too little. It
works on every iPhone and Android device and needs no download there.

## Errors

Every member rejects with a `TranslatorError`.

| Code                    | When                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unknown-language`      | The language of the text could not be found; set `from`                                                                                                 |
| `unsupported-languages` | The device cannot translate between the two: `availability` is `unsupported`                                                                            |
| `not-downloaded`        | A language is missing and could not be downloaded: the user refused, there is no connection, the app is not on screen, or the browser waits for a press |
| `unavailable`           | iOS before 18, or a browser without a translator                                                                                                        |
| `failed`                | The system failed, or on iOS before 26 the app is not on screen; `message` says what happened                                                           |

## Platform notes

- **iOS** translates from iOS 18 with the system's Translation framework, the one of the
  Translate app. The simulator answers `unsupported` for every pair, so try it on a device. `identify` works
  on every version.
- **Android** uses ML Kit, which adds about 5 MB to the app. It translates most pairs
  through English. It writes Chinese only with simplified letters, so `zh-Hant` is
  `unsupported` as `to`.
- **On the web** it needs Chrome or Edge 138 or later on a computer. Elsewhere
  `availability` answers `unsupported` and the others reject with `unavailable`.
  `languages()` is empty, since a browser does not list them: ask `availability`.
- **Apple TV** has no translator: every member rejects with a `CrosstiveError` whose code
  is `unavailable`.
