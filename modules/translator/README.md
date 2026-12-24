# @crosstive/translator

Translates text and tells its language, on the device. Implemented in Swift with
the system's Translation framework, in Kotlin with ML Kit, and in TypeScript with
the browser's own translator.

**Works on:** iOS, Android, Web.

```ts
import { Translator } from "@crosstive/translator";

await Translator.translate("Where is the harbor?", { to: "ko" });
const [guess] = await Translator.identify("Où est le port ?"); // "fr"
```

On Android, credit Google where the app shows a translation, as
[ML Kit's guidelines](https://developers.google.com/ml-kit/language/translation/translation-terms)
ask.

## Install

```bash
npx crosstive add translator
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/translator). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/translator/generated/reference.md),
which is generated from the module's Rust spec.
