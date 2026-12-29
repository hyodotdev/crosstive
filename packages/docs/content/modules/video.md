---
title: Video
description: A video player view, implemented in Swift with AVPlayer, in Kotlin with Media3 ExoPlayer, and with a video element on the web.
generated: api video
---

```bash
npx crosstive add video
```

```tsx
import { Video } from "@crosstive/video";

<Video
  source="https://example.com/movie.mp4"
  poster="https://example.com/movie.jpg"
  controls
  style={{ width: "100%", aspectRatio: 16 / 9 }}
/>;
```

The video plays as soon as it can, because `paused` is `false` unless set. Its
size comes from `style`, like any `View`.

## Setup

Nothing for a video that plays on screen. On Android the module brings
AndroidX Media3 into the app. Picture in Picture and sound in the background
need a few lines in `crosstive.json`; see
[Picture in Picture](#picture-in-picture) and
[Sound in the background](#sound-in-the-background).

## An inline player

`controls` shows the system's own controls: AVPlayerViewController's on iOS
and Apple TV, Media3's PlayerView on Android, and the browser's on the web.
They include full screen, so nothing else is needed.

```tsx
import { useState } from "react";
import { Text, View } from "react-native";
import { Video } from "@crosstive/video";

export function Lesson({ uri }: { uri: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <View>
      <Video
        source={uri}
        paused // waits for the user to press play
        controls
        onFailed={({ message }) => setError(message)}
        style={{ width: "100%", aspectRatio: 16 / 9 }}
      />
      {error && <Text>{error}</Text>}
    </View>
  );
}
```

A user's pause or play in the controls stays until `paused` itself changes or
another `source` comes, and a speed they chose until `rate` or the `source` does.
Setting `paused` to the value it already has changes nothing.

## A muted clip that loops in a feed

```tsx
<Video
  source={clip.uri}
  muted
  repeats
  contentFit="cover"
  audioMix="mix"
  keepsAwake={false}
  progressIntervalMs={0}
  style={{ width: "100%", aspectRatio: 9 / 16 }}
/>
```

- `muted` lets the clip start without a tap in every browser, and on iOS it
  leaves music from other apps playing.
- `repeats` starts it again at the end, without an `onEnded`.
- `progressIntervalMs={0}` sends no `onProgressed`, which a feed of many clips
  does not need.

A clip that scrolls off screen keeps its player while React keeps the view. To
play only the clip in view, pass `paused={!visible}` from the list's
`onViewableItemsChanged`.

## Custom controls

Leave `controls` off and drive the video from your own buttons. Commands go
through a `ref`, and the events say where playback is.

```tsx
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Video, type VideoHandle, type VideoState } from "@crosstive/video";

export function Player({ uri }: { uri: string }) {
  const video = useRef<VideoHandle>(null);
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState<VideoState>("idle");
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState<number | null>(null);

  return (
    <View>
      <Video
        ref={video}
        source={uri}
        paused={paused}
        onLoaded={(load) => setDurationMs(load.durationMs)}
        onProgressed={(progress) => setPositionMs(progress.positionMs)}
        onStateChanged={(change) => setState(change.state)}
        onSeeked={(seek) => setPositionMs(seek.positionMs)}
        onEnded={() => setPaused(true)}
        style={{ width: "100%", aspectRatio: 16 / 9 }}
      />
      <Text>
        {state === "buffering"
          ? "Loading"
          : `${Math.floor(positionMs / 1000)} / ${Math.floor((durationMs ?? 0) / 1000)} s`}
      </Text>
      <Pressable onPress={() => setPaused(!paused)}>
        <Text>{paused ? "Play" : "Pause"}</Text>
      </Pressable>
      <Pressable
        onPress={() => video.current?.seekTo(Math.max(0, positionMs - 10_000))}
      >
        <Text>Back 10 s</Text>
      </Pressable>
      <Pressable onPress={() => video.current?.enterFullscreen()}>
        <Text>Full screen</Text>
      </Pressable>
    </View>
  );
}
```

`seekTo` can come before the video is ready; it is applied once the video can
play, and `onSeeked` follows. Of several quick seeks, only the last one sends
`onSeeked`. A seek after the end plays again unless `paused` is `true`.
To play an ended video from the start, set `paused` to `false`; it needs no
`seekTo(0)`.

### Events

| Event                       | When                                                                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onLoaded`                  | Once per source, when its length and size are known. A live stream has no `durationMs`, and a source with only sound has `width` and `height` `0`. |
| `onProgressed`              | Every `progressIntervalMs` while the state is `playing`, with `positionMs` and `bufferedMs`.                                                       |
| `onStateChanged`            | `idle`, `buffering`, `playing`, `paused`, or `ended`; only when the state changes.                                                                 |
| `onSeeked`                  | A `seekTo` landed.                                                                                                                                 |
| `onEnded`                   | The video reached its end. Never while `repeats` is `true`.                                                                                        |
| `onFullscreenChanged`       | Full screen started or stopped, by a command, the controls, or the system.                                                                         |
| `onPictureInPictureChanged` | Picture in Picture started or stopped.                                                                                                             |
| `onFailed`                  | The source could not be played: a bad URI, an HTTP error, or a format the device cannot decode.                                                    |

A new `source` starts over: the state goes back to `idle`, and `onLoaded`
comes again. A view that is removed sends nothing more, and its player stops
and is released; so does every player when the JavaScript reloads.

## A full-screen viewer

`enterFullscreen` shows the video over the whole screen with the system's
controls, even when the view has `controls` off. The user leaves with the
close button, a swipe down on iOS, the back button on Android, or Escape on
the web; `exitFullscreen` does the same from code.

```tsx
const video = useRef<VideoHandle>(null);

<Video
  ref={video}
  source={uri}
  onLoaded={() => video.current?.enterFullscreen()}
  onFullscreenChanged={({ fullscreen }) => {
    if (!fullscreen) router.back();
  }}
  style={{ flex: 1 }}
/>;
```

| Platform | What full screen is                                                                                                          |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| iOS      | An AVPlayerViewController presented over the app, playing the same player, so playback goes on without a pause.              |
| Apple TV | The same, with the Siri Remote's controls. Menu leaves it.                                                                   |
| Android  | A full-screen dialog with the status and navigation bars hidden; a swipe from the edge shows them for a moment.              |
| Web      | The Fullscreen API on the `<video>`. Safari on iPhone has no Fullscreen API for elements and uses its own video full screen. |

A browser allows full screen only from a tap or a click, so call
`enterFullscreen` from a press handler on the web, not from `onLoaded`.

## HLS with headers

A URI ending in `.m3u8` plays as HLS and one ending in `.mpd` as DASH. For a
stream whose URI does not end that way, such as one from a signing service,
say what it is with `kind`: `"hls"`, `"dash"`, or `"file"`. `headers` go with
each request, for a stream or file behind sign-in.

When the server redirects to another origin (scheme, host, or port), the headers go
along, except `Authorization` and `Cookie`. The files that an HLS playlist names are
requests of their own: Android and hls.js send them every header, on any server, so
play only streams you trust with it. On iOS the `Cookie` goes to any port of the same
host.

```tsx
<Video
  source="https://cdn.example.com/watch?id=<video id>"
  kind="hls"
  headers={{ Authorization: "Bearer <your token>" }}
  controls
  style={{ width: "100%", aspectRatio: 16 / 9 }}
/>
```

What each platform sends:

| Platform        | Progressive file (MP4, WebM)                              | HLS stream                                                                                         |
| --------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| iOS, Apple TV   | Every header, on every range request                      | Only `Cookie` and, from iOS 16, `User-Agent`; AVFoundation has no public way to add others to HLS. |
| Android         | Every header, on every request                            | Every header, on the playlist and every segment                                                    |
| Web with hls.js | The file is downloaded whole with the headers, then plays | Every header, on the playlist and every segment                                                    |
| Web without it  | The same                                                  | None; the browser sends only its cookies                                                           |

For HLS on iOS behind a token, put the token in the URI (a signed URL) or in a
cookie. A file with headers on the web is downloaded before it plays, so keep
long files public or signed there.

### HLS on the web

Safari and recent versions of Chrome and Edge play HLS by themselves. Firefox and
older versions need [hls.js](https://github.com/video-dev/hls.js), and so do
`headers`. The app installs it and puts it on `globalThis`, and the module uses it
wherever it runs:

```bash
npm install hls.js
```

```ts
// hls.web.ts, which only the web build takes
import Hls from "hls.js";

(globalThis as { Hls?: typeof Hls }).Hls = Hls;
```

```ts
// hls.ts, for the other platforms
export {};
```

Then load it first in `index.js`:

```js
import "./hls";
```

Without hls.js, a browser that has no HLS sends `onFailed`, with a message that
names hls.js.

## Picture in Picture

`pictureInPicture` lets the user and `enterPictureInPicture` move the video to
a small window that stays over other apps. Apple TV has none.

```tsx
<Video
  ref={video}
  source={uri}
  pictureInPicture
  controls
  onPictureInPictureChanged={({ active }) => setInWindow(active)}
  style={{ width: "100%", aspectRatio: 16 / 9 }}
/>
```

- **iOS** needs the `audio` background mode, or the system refuses Picture in
  Picture:

  ```json
  {
    "ios": {
      "infoPlist": {
        "UIBackgroundModes": ["audio"]
      }
    }
  }
  ```

  With `controls`, the controls show the Picture in Picture button; without
  them, `enterPictureInPicture` starts it. Either way the video moves to the
  window by itself when the user leaves the app while it plays.

- **Android** 8.0 and later. The module's manifest marks the app's
  `MainActivity` with `android:supportsPictureInPicture`, so nothing is needed
  for an app made with `npx crosstive create`. An app whose main activity has
  another name adds that attribute to it by hand. From Android 12 the video
  moves to the window by itself when the user goes home while it plays. The
  whole activity becomes the window, and the module shows only the video in
  it. Meanwhile React Native holds back `setTimeout` and `setInterval`; the
  video's events still arrive.

- **The web** uses the browser's Picture-in-Picture API, which Firefox lacks;
  with `controls`, Firefox shows its own Picture in Picture button.

`enterPictureInPicture` does nothing when `pictureInPicture` is `false`, when
the device has no Picture in Picture, or before the video can play.

## Sound in the background

`playsInBackground` keeps the sound going when the app leaves the screen or
the screen turns off. Without it the video pauses there and plays again when
the app comes back, unless `paused` was set meanwhile. A video that would start
while the app is away waits until it is back.

```tsx
<Video
  source={episode.uri}
  playsInBackground
  controls
  style={{ height: 220 }}
/>
```

- **iOS** needs the `audio` background mode, as for Picture in Picture above.
  The picture stops while the app is away, and the sound goes on.
- **Android** plays on while the app is away, and the device stays awake for it. Android
  may stop the app after a while, unless you show the
  [controls](#controls-on-the-lock-screen) below.
- **The web** keeps playing in a background tab when the browser allows it.
  Without `playsInBackground` the video pauses when the tab is hidden, unless it
  is in Picture in Picture.

### Controls on the lock screen

`nowPlaying` shows the video in the system's own controls: on the lock screen, in the
notifications, on a headset, and in a car. The user plays, pauses, and moves through the video
there.

```tsx
<Video
  source={episode.uri}
  playsInBackground
  nowPlaying={{
    title: episode.title,
    artist: episode.show,
    artworkUri: episode.cover,
    skipMs: 10_000,
  }}
  style={{ height: 220 }}
/>
```

They appear when the video starts and go when its view does. With several videos they belong to
the one that started last. `onStateChanged` tells when the user paused there.

- **iOS and the web** need nothing more than `playsInBackground` does.
- **Android** keeps your app alive while they show. From Android 14 it wants a permission for
  that, and Google Play asks you to declare what it is for:

  ```json
  {
    "android": {
      "permissions": ["android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"]
    }
  }
  ```

  Without it the video plays, no controls show, and the log names the permission.

### Sound with other apps

`audioMix` says what happens to other apps' sound:

| `audioMix` | iOS, Apple TV                                         | Android                                       | Web       |
| ---------- | ----------------------------------------------------- | --------------------------------------------- | --------- |
| `solo`     | Others stop; the silent switch is ignored             | Takes audio focus; others pause or go quieter | No effect |
| `mix`      | Plays along with others                               | Takes no focus; plays along                   | No effect |
| `duck`     | Others go quieter while it plays, and come back after | Asks for focus that lets others play quieter  | No effect |

A phone call pauses the video, which goes on after it. On Android a `mix` or a muted
video plays on, because Android tells only an app that asked for the sound.

A muted video takes no audio focus on Android and leaves the iOS audio session
alone, unless it plays in the background or in Picture in Picture.

On iOS the video and [Audio](/modules/audio) share the app's one audio session,
and the last to start playing sets it. A video can play during a recording, and its
sound then follows the recording's route. It ends the microphone of a call that
another library carries, unless the app reports the call with
[Calls](/modules/calls). When a `duck` video stops while another app
plays, that app gets its full sound back, and a sound from Audio that still plays stops.

## Formats

| Format                   | iOS, Apple TV | Android                   | Web                                                  |
| ------------------------ | ------------- | ------------------------- | ---------------------------------------------------- |
| MP4, MOV (H.264, HEVC)   | Yes           | Yes; HEVC on most devices | MP4 H.264 everywhere; HEVC in Safari and some others |
| WebM (VP8, VP9, AV1)     | No            | Yes                       | Chrome, Firefox, Edge; recent Safari only            |
| HLS (`.m3u8`)            | Yes           | Yes                       | Safari, recent Chrome and Edge; others with hls.js   |
| DASH (`.mpd`)            | No            | Yes                       | Where the browser plays it                           |
| MKV                      | No            | Yes                       | No                                                   |
| DRM (FairPlay, Widevine) | No            | No                        | No                                                   |

A format the device cannot play sends `onFailed`. A DASH source on iOS and
Apple TV, and in a browser without DASH, fails at once with a message that
says so; serve those an HLS stream. A `file://` URI plays a video
on the device; on the web, use an `https://` or `blob:` URI.

## Differences from react-native-video

- One view, `Video`, with the system's own controls through `controls`; no
  separate controls component or skins.
- `source` is a URI string and `headers` a separate prop; no `source` object
  with `type`, `bufferConfig`, text tracks, or DRM.
- `onProgressed` comes only while the video plays, on its own interval; it is
  not tied to the platform's time updates.
- `onEnded` never comes while `repeats` is on, and a seek before the video is
  ready is kept for when it is.
- No ads, no caching, no subtitles or track selection, and no DRM. A video that
  needs them is out of this module's scope.
- Apple TV and the web are supported by the same component.

## Platform notes

- **Autoplay on the web.** A browser plays a video with sound only after the
  user has interacted with the page. When it refuses, the video stays paused
  and `onStateChanged` sends `paused`; show a play button, or set `muted`.
- **Volume on iPhone in a browser.** Safari on iOS ignores `volume`; only
  `muted` works there.
- **The screen** stays on while a video plays, unless `keepsAwake` is `false`.
  On the web this uses the Screen Wake Lock API where the browser has it.
- **Leaving the screen.** A view that leaves the window, such as a screen
  under another in a stack, pauses its video unless it is in full screen or
  Picture in Picture, and plays again when it comes back. On Android the
  player is released while the view is away and made again as it was. A video
  that had ended stays ended, without another `onEnded`.
- **Rotation.** `onLoaded` reports the size as the video is shown, after the
  rotation recorded in the file.
- **Headphones.** Unplugging them pauses the video on iOS and Android.
