---
title: Speech
description: Text read aloud with the device's voices, implemented in Swift and Kotlin, and in TypeScript on the web with the Web Speech API.
generated: api speech
---

```bash
npx crosstive add speech
```

```ts
import { Speech } from "@crosstive/speech";

const id = await Speech.speak("Your order is ready.");
// `id` names this text in every event: started, wordReached, finished, ...
```

## Setup

Nothing: no permission and no key. The voices are the device's own.

- **Android** reads with the speech engine the user chose in the system
  settings, such as Speech Services by Google. The module declares that the
  app looks for speech engines, which Android 11 and later require; a build
  adds it to the manifest.
- **The web** needs a tap or a key press on the page before the first text:
  until then Chrome and Safari refuse to read, and the text ends with
  `failed`.

## Read a sentence

`speak` queues the text after what is already waiting and returns its id at
once, before reading starts. Each text then ends with exactly one of
`finished`, `stopped`, or `failed`.

```ts
import { Speech, SpeechError } from "@crosstive/speech";

try {
  await Speech.speak("Turn left in 200 meters.", { language: "en-US" });
} catch (error) {
  if (!(error instanceof SpeechError)) throw error;
  // unsupported-language: no voice for en-US. unavailable: no speech engine.
  console.warn(error.code, error.message);
}
```

The second argument holds the options and can be left out.

| Option      | Range                                                               | Unless set                          |
| ----------- | ------------------------------------------------------------------- | ----------------------------------- |
| `language`  | A BCP 47 tag, such as `en-GB`                                       | The device's language               |
| `voice`     | An `id` from `voices()`                                             | The system's voice for the language |
| `rate`      | `0.1` to `4`; `1` is normal                                         | `1`                                 |
| `pitch`     | `0.5` to `2`; `1` is normal                                         | `1`                                 |
| `volume`    | `0` to `1`, of the device's volume                                  | `1`                                 |
| `interrupt` | `true` drops everything waiting first, so this text is read at once | `false`                             |

A value outside its range rejects with `invalid-input` on every platform.
`voice` wins over `language` when both are set.

**What `rate` does.** Android and the web pass it to the engine as it is, so
`2` reads twice as fast. iOS measures speed on its own scale, from a minimum
through a normal speed to a maximum, which does not grow in proportion: the
module spreads `0.1` to `1` over minimum to normal, and `1` to `4` over normal
to maximum. So `1` is the same speed everywhere, `4` is the fastest iOS reads,
and values in between are close to, not exactly, the same speed on iOS.

## Choose a voice

`voices()` lists what the device has. Prefer the best one and fall back to the
language alone, which lets the system pick:

```ts
import { Speech, type Voice } from "@crosstive/speech";

const rank: Record<Voice["quality"], number> = {
  premium: 0,
  enhanced: 1,
  default: 2,
};

const british = (await Speech.voices())
  .filter((voice) => voice.language.toLowerCase().startsWith("en-gb"))
  .sort((a, b) => rank[a.quality] - rank[b.quality]);

await Speech.speak(
  "Good evening. Your order is ready.",
  british.length > 0 ? { voice: british[0].id } : { language: "en-GB" },
);
```

A voice's `id` is fixed on one device but differs between devices and
platforms, so store the language and look the voice up again. On iOS users add
better voices in **Settings > Accessibility > Spoken Content > Voices**; on
Android in the speech engine's settings.

## The queue

Texts are read one after another, in the order `speak` was called. The same
rules hold on iOS, Android, and the web:

- **`interrupt: true`** stops what is being read and drops what waits; each
  of those gets `stopped`, in order, before the new text starts.
- **`stop()`** does the same without a new text.
- **`pause()`** holds reading where it is and returns `true`, or `false` when
  nothing is being read. **Android cannot hold its place**: there `pause()`
  stops everything, with `stopped` for each text, and returns `false`.
- **`resume()`** goes on and returns `true`, or `false` when nothing was
  paused. On Android it always returns `false`.
- **`isSpeaking()`** is `true` while a text is read, paused, or waiting.

## Events

Every event carries the `id` that `speak` returned. Events that happen while no
listener is subscribed are not kept.

| Event           | When                                                        | Payload               |
| --------------- | ----------------------------------------------------------- | --------------------- |
| `onStarted`     | The voice began reading the text                            | `{id}`                |
| `onWordReached` | The voice reached a word; see below                         | `{id, start, length}` |
| `onFinished`    | The text was read to its end                                | `{id}`                |
| `onStopped`     | `stop`, `pause` on Android, or `interrupt` dropped the text | `{id}`                |
| `onFailed`      | The engine could not read it                                | `{id, message}`       |

`start` and `length` count UTF-16 units, as JavaScript strings do, so
`text.slice(start, start + length)` is the word. Not every voice reports words:
iOS voices do, Android from Android 8 with most voices of Speech Services by
Google, and on the web local voices do while network voices in Chrome do not.

## A read-aloud button that highlights each word

The component reads its text, marks the word being read, and stops when the
screen goes away.

```tsx
import { Speech, SpeechError, type SpokenWord } from "@crosstive/speech";
import { useEffect, useState } from "react";
import { Alert, Button, Text, View } from "react-native";

export function ReadAloud({ text }: { text: string }) {
  const [reading, setReading] = useState<string | null>(null);
  const [word, setWord] = useState<SpokenWord | null>(null);

  useEffect(() => {
    const ended = ({ id }: { id: string }) =>
      setReading((current) => (current === id ? null : current));
    const subscriptions = [
      Speech.onWordReached(setWord),
      Speech.onFinished(ended),
      Speech.onStopped(ended),
      Speech.onFailed((failure) => {
        ended(failure);
        Alert.alert("Could not read the text", failure.message);
      }),
    ];
    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
      // Leaving the screen ends reading.
      void Speech.stop();
    };
  }, []);

  const read = async () => {
    try {
      setReading(await Speech.speak(text, { interrupt: true }));
    } catch (error) {
      if (!(error instanceof SpeechError)) throw error;
      Alert.alert("Could not read the text", error.message);
    }
  };

  const mark = reading !== null && word?.id === reading ? word : null;
  return (
    <View>
      <Text>
        {mark === null ? (
          text
        ) : (
          <>
            {text.slice(0, mark.start)}
            <Text style={{ backgroundColor: "#ffe58f" }}>
              {text.slice(mark.start, mark.start + mark.length)}
            </Text>
            {text.slice(mark.start + mark.length)}
          </>
        )}
      </Text>
      {reading === null ? (
        <Button title="Read aloud" onPress={read} />
      ) : (
        <Button title="Stop" onPress={() => Speech.stop()} />
      )}
    </View>
  );
}
```

`Speech.stop()` stops every text of the app, not only this component's.

## Errors

`speak` rejects with a `SpeechError` before anything is queued. The other
members never reject.

| Code                   | When                                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-input`        | `text` is empty or only spaces, longer than 4,000 characters on Android or 32,767 on the web, or `rate`, `pitch`, or `volume` is out of range; `message` says which |
| `not-found`            | `voice` is not an `id` that `voices()` lists                                                                                                                        |
| `unsupported-language` | No voice reads `language`                                                                                                                                           |
| `unavailable`          | Android has no speech engine, or it did not start within 15 seconds; the browser has no `speechSynthesis`                                                           |

A failure while reading is not an error of `speak`: the text ends with
`onFailed`.

## Platform notes

- **iOS and tvOS** read with `AVSpeechSynthesizer` in an audio session of its
  own: other apps' sound is lowered while it reads and comes back after. The
  app's own audio session, which `@crosstive/audio` sets up, is left alone.
  `needsNetwork` is always `false`. `premium` voices exist from iOS 16.
  `onFailed` fires only when the system's audio services restart, which ends
  every text.
- **Android** plays at the media volume and lowers other apps' sound while it
  reads from Android 8. `name` is the engine's name for a voice, such as
  `ko-kr-x-ism-local`. A voice with `needsNetwork` fails with `onFailed` when
  the device is offline. The first call connects to the engine, which can take
  a moment.
- **The web** lists voices a moment after the page loads; `voices()` waits up
  to a second for them. Browsers do not say how good a voice is, so `quality`
  is always `default`. Chrome stops a text read by a network voice after about
  15 seconds: read long text in sentences, or choose a voice with
  `needsNetwork: false`. Some mobile browsers ignore `pause`.
- **A reload of the JavaScript** stops reading and empties the queue, without
  events.
