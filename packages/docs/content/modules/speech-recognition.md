---
title: SpeechRecognition
description: Turns speech into text, from the microphone or a recording. Implemented in Swift and Kotlin, and in TypeScript on the web with the Web Speech API.
generated: api speech-recognition
---

```bash
npx crosstive add speech-recognition
```

```ts
import { SpeechRecognition } from "@crosstive/speech-recognition";

export async function dictate(): Promise<string> {
  const access = await SpeechRecognition.requestPermission();
  if (access !== "granted") return "";
  return SpeechRecognition.listen(); // returns when the user stops speaking
}
```

## Setup

- **iOS** asks the user for the microphone. It also asks for speech recognition
  before iOS 26, and later for a language it has no model for. Say why in `crosstive.json`, and build the app again:

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSMicrophoneUsageDescription": "Write notes by speaking.",
        "NSSpeechRecognitionUsageDescription": "Turn what you say into text."
      }
    }
  }
  ```

- **Android** needs nothing from you: the build adds the microphone permission.
- **The web** asks for the microphone in the browser, on `https://` pages and
  `localhost` only.

`isAvailable()` tells whether the device can recognize speech. Some browsers, such
as Firefox, and Android devices without a speech app cannot.

## Show the text while the user speaks

`onHeard` gives all text so far each time it changes. Replace what you show, and
do not append: later words can correct earlier ones.

```tsx
import { useEffect, useState } from "react";
import { Button, Text, View } from "react-native";
import {
  SpeechRecognition,
  SpeechRecognitionError,
} from "@crosstive/speech-recognition";

export function Dictation() {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);

  useEffect(() => {
    const heard = SpeechRecognition.onHeard(setText);
    return () => {
      heard.remove();
      SpeechRecognition.stop();
    };
  }, []);

  const listen = async () => {
    setListening(true);
    try {
      await SpeechRecognition.requestPermission();
      setText(await SpeechRecognition.listen({ language: "en-US" }));
    } catch (error) {
      if (!(error instanceof SpeechRecognitionError)) throw error;
      setText(error.message);
    } finally {
      setListening(false);
    }
  };

  return (
    <View>
      <Text>{text}</Text>
      <Button
        title={listening ? "Done" : "Speak"}
        onPress={() => (listening ? SpeechRecognition.stop() : listen())}
      />
    </View>
  );
}
```

Without the permission, `listen` fails with `permission-denied`, whose message
says so. It returns after a pause, or when you call `stop`. The text is empty when
nothing was said. For dictation that goes on over pauses, pass
`continuous: true` and call `stop` yourself.

A phone call, a changed microphone, and leaving the app also end listening on
iOS. `listen` then returns what was heard until there.

While the app listens on iOS, its own sounds, such as those of
[Audio](/modules/audio) and [Video](/modules/video), play quietly through the
earpiece. They go on as before when `listen` returns. When another app played in
the meantime, the app's sounds stop instead, and that app goes on.

## Options

| Option       | What it does                                                             |
| ------------ | ------------------------------------------------------------------------ |
| `language`   | The language as a BCP 47 tag, such as `"ko-KR"`; the device's unless set |
| `continuous` | Goes on over pauses until `stop`                                         |
| `phrases`    | Names and terms to expect. Android uses them from version 13 on; not web |
| `onDevice`   | Fails rather than sending the sound to a server                          |

`languages()` lists the languages. The list is empty in browsers and before
Android 13, where the system does not tell.

## Where the sound goes

| Platform         | Recognized                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS 26 and later | On the device. iOS downloads a language the first time, so that call takes longer. A language it has no model for goes the way of iOS 15 to 18 |
| iOS 15 to 18     | On the device where it can, otherwise by Apple                                                                                                 |
| Android          | By the device's speech app, mostly Google's, on the device or on a server                                                                      |
| Web              | By the browser, mostly on its maker's server                                                                                                   |

With `onDevice: true` the sound stays on the device, and `listen` fails with
`unsupported-language` where that cannot be had. On Android this needs version 12.

## Turn a recording into text

On iOS, `transcribeIOS` reads a sound or video file. `lines` holds the text in
parts short enough for subtitles, each with its times in milliseconds:

```ts
import { SpeechRecognition } from "@crosstive/speech-recognition";
import { Platform } from "react-native";

const clock = (milliseconds: number) =>
  new Date(milliseconds).toISOString().slice(11, 23);

/** WebVTT subtitles for a recording in English. */
export async function subtitles(uri: string): Promise<string | null> {
  if (Platform.OS !== "ios") return null;
  const { lines } = await SpeechRecognition.transcribeIOS(uri, {
    language: "en-US",
  });
  const cues = lines.map(
    ({ startMs, endMs, text }) =>
      `${clock(startMs)} --> ${clock(endMs)}\n${text}`,
  );
  return ["WEBVTT", ...cues].join("\n\n");
}
```

`words` has the times of each word, to highlight it while the sound plays, and
`text` is all of it.

## Errors

| Code                   | When                                                         | Then                                   |
| ---------------------- | ------------------------------------------------------------ | -------------------------------------- |
| `permission-denied`    | The app may not listen                                       | Call `requestPermission` first         |
| `busy`                 | It listens already, or the app is not on screen              | Call `stop`, or wait                   |
| `unavailable`          | The device or the browser has no recognizer                  | Hide the button                        |
| `unsupported-language` | The recognizer does not know the language, or not `onDevice` | Offer one of `languages()`             |
| `network`              | The recognizer needs a network                               | Try again later                        |
| `unreadable`           | The file is not there, or holds no sound                     | Check the URI                          |
| `failed`               | Anything else; `message` holds what the system said          | Show it, and let the user type instead |
