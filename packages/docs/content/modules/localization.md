---
title: Localization
description: The user's preferred languages, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api localization
---

```bash
npx crosstive add localization
```

```ts
import { Localization } from "@crosstive/localization";

const [{ tag, language, region }] = Localization.locales();
// "ko-KR", "ko", "KR"
```

## Setup

The module needs none. List the languages of the app in `crosstive.json`, or
iOS shows its own screens, such as the date and photo pickers, in English to
everyone:

```json
{
  "name": "MyApp",
  "locales": {
    "ko": "assets/locales/ko.json",
    "ar": "assets/locales/ar.json"
  }
}
```

A file holds the [translated permission texts and app name](/cli/build#keys),
and may be `{}`. The setting reaches the app with the next build.

## Choosing a language

The list is never empty, with the most preferred language first. Take the
first one the app is translated into:

```ts
const translated = ["en", "ko", "ja"];
const language =
  Localization.locales().find((locale) => translated.includes(locale.language))
    ?.language ?? "en";
```

## Right-to-left languages

With `ar`, `he`, or another right-to-left language in `locales`, React Native
mirrors the app for a user of that language: rows run from the right, and the
back button moves to the other side. Write `marginStart` and `paddingEnd`, not
`marginLeft` and `paddingRight`, so your spacing follows.

Android mirrors the app without the setting. An app that is not translated into
such a language can turn mirroring off in `index.js`. The call counts from the
next start of the app:

```js
import { I18nManager } from "react-native";

I18nManager.allowRTL(false);
```

## Platform notes

- **`region` is `null`** when the user's language names none.
- **Read it again when the app returns to the foreground** if it should follow
  a change in the settings. iOS restarts the app when its language changes.
