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

Nothing.

## Choosing a language

The list is never empty, with the most preferred language first. Take the
first one the app is translated into:

```ts
const translated = ["en", "ko", "ja"];
const language =
  Localization.locales().find((locale) => translated.includes(locale.language))
    ?.language ?? "en";
```

## Platform notes

- **`region` is `null`** when the user's language names none.
- **Read it again when the app returns to the foreground** if it should follow
  a change in the settings. iOS restarts the app when its language changes.
