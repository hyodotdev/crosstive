# @crosstive/speech-recognition

Turns speech into text, implemented in Swift and Kotlin with the system's recognizer, and in TypeScript on the web with the Web Speech API.

**Works on:** iOS, Android, Web.

```ts
import { SpeechRecognition } from "@crosstive/speech-recognition";

const heard = SpeechRecognition.onHeard((text) => console.log(text));

if ((await SpeechRecognition.requestPermission()) === "granted") {
  // Returns when the user stops speaking.
  const text = await SpeechRecognition.listen({ language: "en-US" });
}
heard.remove();
```

`transcribeIOS` turns a recording into text with times, for subtitles.

## Install

```bash
npx crosstive add speech-recognition
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Setup, examples, and behavior are in the
[documentation](https://crosstive.hyo.dev/modules/speech-recognition). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/speech-recognition/generated/reference.md),
which is generated from the module's Rust spec.
