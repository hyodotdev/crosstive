---
title: Audio
description: Microphone recording and sound playback, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api audio
---

```bash
npx crosstive add audio
```

```ts
import { Platform } from "react-native";
import { Audio } from "@crosstive/audio";

// Apple TV has no microphone.
if (
  !Platform.isTV &&
  (await Audio.requestRecordingPermission()) === "granted"
) {
  await Audio.startRecording();
  // Three seconds here; in an app, until the user taps Stop.
  await new Promise<void>((done) => setTimeout(done, 3000));
  const recording = await Audio.stopRecording(); // {uri, duration}
  const sound = await Audio.load(recording.uri);
  Audio.play(sound.id);
}
```

## Setup

- **iOS** requires a text that tells the user why the app records, also in an app
  that only plays. Set it in `crosstive.json` and build the app again; the build
  stops until it is there:

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSMicrophoneUsageDescription": "Record voice notes."
      }
    }
  }
  ```

- **Android** needs nothing from you: the build adds the microphone
  permission, and `requestRecordingPermission` shows the system prompt. In an
  app you maintain by hand, `npx crosstive doctor` names the permission to add.
- **The web** asks for the microphone in the browser, which allows it only on
  `https://` pages and `localhost`.
- **Apple TV** plays but does not record: `requestRecordingPermission`,
  `startRecording`, and `stopRecording` reject with `unavailable`, and
  `onRecordingProgress` and `onRecordingInterrupted` never fire.

## Record from the microphone

`startRecording` never asks for the microphone; call
`requestRecordingPermission` first, or it fails with `permission-denied`. That
returns `granted` or `denied`, a text, so compare it: `if ("denied")` is true too. One
recording runs at a time, and a second `startRecording` fails with `busy`.

Apple TV has no microphone, so guard recording with `Platform.isTV`:

```ts
if (Platform.isTV) return;
const subscription = Audio.onRecordingProgress(({ duration, level }) => {
  // About ten times a second: seconds so far, loudness from 0 to 1.
});
await Audio.startRecording();
// ...
const recording = await Audio.stopRecording();
subscription.remove();
```

### When a recording is cut off

A phone call or another app that takes the microphone ends the recording, and so
does unplugging the microphone or revoking its permission on the web.
`onRecordingInterrupted` fires once, and `stopRecording` then returns what was
recorded until that moment:

```ts
if (Platform.isTV) return;
const interrupted = Audio.onRecordingInterrupted(
  async ({ duration, message }) => {
    console.log(`Stopped after ${duration} s: ${message}`);
    try {
      const recording = await Audio.stopRecording();
    } catch {
      // It was cut off before it held any sound.
    }
  },
);
// When the screen closes: interrupted.remove();
```

Until that `stopRecording`, a new `startRecording` fails with `busy`. A
recording never resumes by itself. On Android a recording cut off before it held
any sound has no file, and `stopRecording` fails with `failed`.

## Play a sound

`load` opens a `file://` URI, such as a recording's, or an `https://` URL,
and returns a sound with an `id` and its `duration`. Sounds play
independently; `unload` releases one.

```ts
const sound = await Audio.load(recording.uri);
const subscription = Audio.onPlaybackChanged((status) => {
  if (status.sound === sound.id) {
    console.log(status.position, status.playing, status.finished);
  }
});
Audio.play(sound.id);
Audio.seek(sound.id, 10);
Audio.pause(sound.id);
Audio.unload(sound.id);
```

`onPlaybackChanged` fires when a sound starts, pauses, or finishes, and about
four times a second while it plays. After a sound finishes, `play` starts it
from the beginning.

### When a sound fails

`onPlaybackFailed` fires once when a sound that loaded cannot go on, such as
when the connection is lost or the file is damaged:

```ts
const failed = Audio.onPlaybackFailed(({ sound, message }) => {
  console.log(`Sound ${sound} failed: ${message}`);
  Audio.unload(sound);
});
// When the screen closes: failed.remove();
```

The sound has stopped, and `play` and `seek` on it fail with `failed`. `load`
it again to retry. A sound that cannot be opened at all fails in `load`, with
`cannot-load`.

## Reloads

Reloading the JavaScript ends a recording, discards its file, and releases
every sound. Files that `stopRecording` returned stay.

## Platform notes

- **Android 9 and older do not tell an app that a call silenced it**, so the
  recording continues without sound and no `onRecordingInterrupted` fires.

- **Recordings are temporary files**, in the cache directory on Android and
  the temporary directory on iOS. The system may clear them, and `load` then
  fails with `cannot-load`. Copy a recording you want to keep.
- **iOS records and plays in one audio session** that plays through the
  speaker and ignores the mute switch.
- **On the web a recording is a `blob:` URL** that lasts as long as the page,
  in the format the browser records, such as WebM. A browser that has not
  seen a tap on the page may refuse to play. `onPlaybackFailed` then fires, and
  `play` works after a tap without loading the sound again.
