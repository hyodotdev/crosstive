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
if (!Platform.isTV && (await Audio.requestPermission()) === "granted") {
  await Audio.startRecording();
  // Three seconds here; in an app, until the user taps Stop.
  await new Promise<void>((done) => setTimeout(done, 3000));
  const recording = await Audio.stopRecording(); // {uri, durationMs}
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
  permission, and `requestPermission` shows the system prompt. In an
  app you maintain by hand, `npx crosstive doctor` names the permission to add.
- **The web** asks for the microphone in the browser, which allows it only on
  `https://` pages and `localhost`.
- **Apple TV** plays but has no microphone: every call that records, listens, or
  asks for the microphone rejects with `unavailable`, and its events never
  fire.

Playing or recording while the app is in the background needs
[one more setting](#in-the-background).

## Record from the microphone

Outside a browser `startRecording` never asks for the microphone; call
`requestPermission` first, or it fails with `permission-denied`. That
returns `granted` or `denied`, a text, so compare it: `if ("denied")` is true too.
`permission` tells the same without asking, and `not-asked` before the
first time. One recording runs at a time, and a second `startRecording` fails
with `busy`.

Apple TV has no microphone, so guard recording with `Platform.isTV`:

```ts
if (Platform.isTV) return;
const subscription = Audio.onRecordingProgressed(({ durationMs, level }) => {
  // About ten times a second: milliseconds so far, loudness from 0 to 1.
});
await Audio.startRecording();
// ...
const recording = await Audio.stopRecording();
subscription.remove();
```

### Quality, length, and microphone

```ts
if (Platform.isTV) return;
const [first] = await Audio.microphones(); // {id, name}, such as a headset's
await Audio.startRecording({
  quality: "voice",
  maxDurationMs: 60_000,
  microphone: first?.id,
});
```

| `quality`  | For               | Samples a second | Size of a minute |
| ---------- | ----------------- | ---------------- | ---------------- |
| `voice`    | Speech            | 16,000, mono     | About 0.25 MB    |
| `standard` | Anything, default | 44,100, mono     | About 0.7 MB     |
| `high`     | Music             | 48,000, stereo   | About 1.9 MB     |

On iOS and Android the file is AAC in an `.m4a`. A browser chooses the format
and the sample rate itself, and takes only the bit rate from `quality`.

After `maxDurationMs` the recording ends, and `onRecordingInterrupted` tells
so. Leave `microphone` out to let the system choose; it also does so when the
one you name is gone.

### Pause and go on

`pauseRecording` leaves out what is said until `resumeRecording`. Both parts are
in the same file, and `durationMs` counts only what was recorded:

```ts
if (Platform.isTV) return;
await Audio.pauseRecording();
// ...
await Audio.resumeRecording();
```

### When a recording is cut off

A phone call or another app that takes the microphone ends the recording, and so
does unplugging the microphone or revoking its permission on the web.
`onRecordingInterrupted` fires once, and `stopRecording` then returns what was
recorded until that moment:

```ts
if (Platform.isTV) return;
const interrupted = Audio.onRecordingInterrupted(
  async ({ durationMs, message }) => {
    console.log(`Stopped after ${durationMs / 1000} s: ${message}`);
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

## Hear the microphone live

`startListening` gives your code the sound itself, for a tuner, a voice
message to a server, or a speech model. It writes no file. `onHeard` fires
about ten times a second:

```ts
if (Platform.isTV) return;
const heard = Audio.onHeard(({ samples, sampleRate, level }) => {
  const numbers = new Int16Array(samples); // from -32,768 to 32,767, in mono
  console.log(numbers.length, sampleRate, level);
});
const interrupted = Audio.onListeningInterrupted(({ message }) => {
  console.log(`A call took the microphone: ${message}`);
});
await Audio.startListening({ sampleRate: 16000 });
// ...
await Audio.stopListening();
heard.remove();
interrupted.remove();
```

`sampleRate` is from `8000` to `48000`, and `16000` unless set, which is what
speech models expect. The samples are 16-bit PCM, low byte first, ready to send
over a WebSocket. A second `startListening` fails with `busy`. Listening needs the
same permission as a recording, and only works while the app is on the screen. When
a call or another app takes the microphone, listening ends, and
`onListeningInterrupted` tells so. To turn
speech into text on the device, use
[SpeechRecognition](/modules/speech-recognition) instead.

## Play a sound

`load` opens a `file://` URI, such as a recording's, or an `https://` URL,
and returns a sound with an `id` and its `durationMs`. Sounds play
independently; `unload` releases one.

```ts
const sound = await Audio.load(recording.uri);
const subscription = Audio.onPlaybackChanged((status) => {
  if (status.sound === sound.id) {
    console.log(status.positionMs, status.playing, status.finished);
  }
});
Audio.play(sound.id);
Audio.seekTo(sound.id, 10_000);
Audio.pause(sound.id);
Audio.unload(sound.id);
```

`onPlaybackChanged` fires when a sound starts, pauses, or finishes, after a
`seekTo`, and about four times a second while it plays. `waiting` is `true` while
a sound that plays waits for the network. After a sound finishes, `play` starts
it from the beginning.

### Volume, speed, and repeat

`adjust` changes a sound, also while it plays. What you leave out stays as it
is:

```ts
Audio.adjust(sound.id, { volume: 0.5 }); // from 0 to 1
Audio.adjust(sound.id, { rate: 1.5 }); // from 0.25 to 4, with the same pitch
Audio.adjust(sound.id, { repeats: "track" }); // again and again
```

Safari on an iPhone or iPad leaves the volume to the user and ignores
`volume`.

### Play one track after another

`loadTracks` opens a list as one sound, and goes on to the next track by itself,
also while the app is in the background. `track` in the status is the position
in the list, from `0`:

```ts
const album = await Audio.loadTracks([
  { uri: "https://example.com/one.mp3", title: "One" },
  { uri: "https://example.com/two.mp3", title: "Two" },
]);
Audio.play(album.id);
Audio.skipTo(album.id, 1);
Audio.addTracks(album.id, [{ uri: "https://example.com/three.mp3" }]);
Audio.removeTrack(album.id, 0);
Audio.adjust(album.id, { repeats: "all" });
```

`repeats` is `off`, `all` for the whole list, or `track` for the one that plays.
A position the list does not have fails with `not-found`. When you remove
the track that plays, the next one follows, or the one before it when it was the
last.

### Controls on the lock screen

`showControls` puts the sound on the lock screen, in the notifications, and on a
headset or in a car, with the `title`, `artist`, `album`, and `artworkUri` of the
track. The buttons work without your code; `onPlaybackChanged` tells what the
user did. It needs the setting [below](#in-the-background).

```ts
const episode = await Audio.loadTracks([
  {
    uri: "https://example.com/episode.mp3",
    title: "Tides",
    artist: "Coastal Radio",
    artworkUri: "https://example.com/cover.jpg",
  },
]);
Audio.showControls(episode.id, { skipMs: 15_000 });
Audio.play(episode.id);
```

With `skipMs` the buttons go back and ahead in the track, as podcasts want
it; without, they go to the track before and after. One sound has the controls
at a time. `hideControls` or `unload` takes them away. A browser shows them
where its system does.

## In the background

Sound stops when the app leaves the screen unless the app says that it plays or
records there. Set it in `crosstive.json` and build the app again:

```json
{
  "ios": {
    "infoPlist": {
      "UIBackgroundModes": ["audio"]
    }
  },
  "android": {
    "permissions": [
      "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
      "android.permission.FOREGROUND_SERVICE_MICROPHONE"
    ]
  }
}
```

Take only the Android permission you need: Google Play asks in the Play Console
what each one is for. Without the first, `showControls` fails with `failed` on
Android 14 and later, also while the app is on the screen.

- **To play**, call `showControls`. Android keeps an app playing only
  while the controls are shown.
- **To record**, pass `backgroundNotificationAndroid`. Android shows it while the
  recording runs, and iOS shows its own sign:

  ```ts
  if (Platform.isTV) return;
  await Audio.startRecording({
    backgroundNotificationAndroid: {
      title: "Recording",
      text: "Tap to come back",
    },
  });
  ```

  Start it while the app is on the screen. From Android 13 the notification
  appears only when the user allows notifications; the recording runs either way.

## With the sound of other apps

By default the app's sound stops the music of other apps, and goes on when the
iPhone's silent switch is on. `setMode` changes that for every sound from then
on:

```ts
Audio.setMode({ mix: "mix", obeysSilentSwitch: true }); // for the sounds of a game
Audio.setMode({ mix: "duck" }); // for a voice that speaks over music
Audio.setMode({ usesEarpiece: true }); // for a voice message at the ear
Audio.setMode({}); // as at the start
```

| `mix`  | What other apps' sound does                  |
| ------ | -------------------------------------------- |
| `solo` | Stops. Theirs pauses the app's               |
| `mix`  | Plays along                                  |
| `duck` | Gets quieter until the app's sound has ended |

On iOS a sound also ends the microphone of a call that another library of the app
carries, such as a WebRTC one, unless the app reports the call with
[Calls](/modules/calls).

A phone call pauses the app's sound, which goes on after the call when the
system says so. On Android a sound with `mix: "mix"` plays on during a call,
because Android tells only an app that asked for the sound of the device. In a
browser `setMode` works only in Safari; others always
play along, and none has the earpiece.

### A sound of the app

Every `uri` and `artworkUri` also takes a file bundled with the app. `assetUri` is
the small function from [Image](/modules/image#a-picture-of-the-app), which also
works for sounds:

```ts
const chime = await Audio.load(assetUri(require("./chime.m4a")));
```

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

The sound has stopped, and `play` and `seekTo` on it fail with `failed`. `load`
it again to retry. The play button on the lock screen does not start it either.
A sound that cannot be opened at all fails in `load`, with
`unreadable`, or `network` when its server cannot be reached. A browser tells
`network` only when the device is offline.

## Reloads

Reloading the JavaScript ends a recording, discards its file, releases every
sound, and forgets `setMode`. Files that `stopRecording` returned stay.

## Platform notes

- **Android 9 and older do not tell an app that a call silenced it**, so a
  recording or listening continues without sound, and neither
  `onRecordingInterrupted` nor `onListeningInterrupted` fires.
- **Recordings are temporary files**, in the cache directory on Android and
  the temporary directory on iOS. The system may clear them, and `load` then
  fails with `unreadable`. Copy a recording you want to keep.
- **iOS has one audio session for the whole app**, which
  [Video](/modules/video#sound-with-other-apps) shares.
  While the app records, sounds play through the speaker or the connected
  headset. Music that the app's sound stopped goes on when the last sound and
  the recording have ended.
- **HLS streams** (`.m3u8`) play on iOS, Android, Apple TV, and in Safari.
- **A file behind a sign-in** cannot be opened with your own HTTP headers. Use a
  URL that is signed, or download it with [Transfer](/modules/transfer) first.
- **On the web a recording is a `blob:` URL** that lasts as long as the page,
  in the format the browser records, such as WebM. A browser that has not
  seen a tap on the page may refuse to play. `onPlaybackFailed` then fires, and
  `play` works after a tap without loading the sound again.
