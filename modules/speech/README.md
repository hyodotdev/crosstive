# @crosstive/speech

Text read aloud with the device's voices, implemented in Swift and Kotlin, and in TypeScript on the web with the Web Speech API.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { Speech } from "@crosstive/speech";

const finished = Speech.onFinished(({ id }) => console.log("read", id));
const id = await Speech.speak("Good morning", { language: "en-GB", rate: 1.2 });
```

## Install

```bash
npx crosstive add speech
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Voices, the queue, events, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/speech). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/speech/generated/reference.md),
which is generated from the module's Rust spec.
