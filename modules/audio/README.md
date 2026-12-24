# @crosstive/audio

Microphone recording and sound playback for React Native, implemented in
Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV (part of it), Web.

```ts
import { Platform } from "react-native";
import { Audio } from "@crosstive/audio";

// Apple TV has no microphone.
if (
  !Platform.isTV &&
  (await Audio.requestRecordingPermission()) === "granted"
) {
  await Audio.startRecording();
  // ...
  const recording = await Audio.stopRecording(); // {uri, duration}

  const sound = await Audio.load(recording.uri);
  const subscription = Audio.onPlaybackChanged((status) => {
    console.log(status.position, status.finished);
  });
  Audio.play(sound.id);
}
```

It also plays a list of tracks with controls on the lock screen, changes the
volume and the speed, pauses a recording, and gives your code the microphone's
sound live.

`onRecordingInterrupted` reports a recording that a phone call or another app
cut off, and `onPlaybackFailed` a sound that stopped because of an error.

## Install

```bash
npx crosstive add audio
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/audio). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/audio/generated/reference.md),
which is generated from the module's Rust spec.
