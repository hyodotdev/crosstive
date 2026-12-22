# @crosstive/on-device-ai

Text from the language model built into the device: Apple's Foundation Models on iOS, Gemini Nano on Android, and the browser's own model on the web.

**Works on:** iOS, Android, Web. Many devices have no model; `availability()` tells.

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

if ((await OnDeviceAi.availability()) === "available") {
  await OnDeviceAi.proofread("She dont like apples."); // "She doesn't like apples."
  await OnDeviceAi.generate("Write a one-line thank-you note for a visit.");
}
```

## Install

```bash
npx crosstive add on-device-ai
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Which devices have a model, conversations, pictures, answers as JSON, and
platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/on-device-ai). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/on-device-ai/generated/reference.md),
which is generated from the module's Rust spec.
