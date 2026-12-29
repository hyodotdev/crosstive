# Audio Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Audio.

- **One audio session on iOS**, owned by `Session`: `playback` normally,
  `playAndRecord` while the microphone or the earpiece is in use, and an
  ambient one for the silent switch. Deactivating stops every sound of the app,
  also one of Video, so `Session` does it only 0.7 seconds after the last sound or
  recording ended, only when other apps wait for it, and never during a call that
  another library carries. While a video plays or another module listens
  (`AudioUse`), the end waits for them.
- **Locks on iOS** are taken in one order: the module, then the session. So
  `Session` asks whether it is silent without its own lock, and `starts` tells
  whether something began in between. A sound
  tells its status on its queue `reports`, without its lock, since whoever hears
  it asks every sound.
- **Players.** iOS uses `AVQueuePlayer` with the current and the next item,
  Android `ExoPlayer` on a thread of its own, and the web one `audio` element.
  The player is commanded on the main thread on iOS, so `isPlaying` holds what
  the app asked for until the player follows.
- **One audio focus on Android**, in `Focus`, for every sound of the app.
  ExoPlayer's own focus would make two sounds of one app stop each other.
- **The system's controls on Android** act on the `LoadedSound`, not on its
  player, or the two would disagree. Media3 calls the player on the main thread
  when the user swipes the app away.
- **`RecordingService` ends itself** when it was stopped before it showed its
  notification: Android ends an app that calls `stopService` in between.
- **Background services need a permission that the app sets**, because the Play
  Console asks what it is for. From Android 14 a service without it ends the
  app, so `showControls` and `backgroundNotificationAndroid` fail with `failed` and
  name the permission instead.
- **Recordings are temporary files**: the cache directory on Android, the
  temporary directory on iOS, `blob:` URLs on the web. An app that keeps them
  must expect a file the system removed to fail with `unreadable`.
- **An interruption ends the recording but keeps it** until `stopRecording`
  returns it, so `startRecording` is `busy` in between. It is detected by the
  `AVAudioSession` interruption (from iOS 27, the session deactivated by the
  system) and the recorder that stopped (iOS), the recorder's error listener
  and `isClientSilenced` from Android 10 (Android), and the track's `ended`
  and `mute` (web). Each emits once.
- **A sound that failed stays loaded and fails** in `play` and `seekTo`, so every
  platform behaves the same; `AVPlayer` alone would play on in silence.
- **A reload** calls `javaScriptStopped`, which discards the recording and
  unloads every sound. The web needs nothing: the page is gone.
- **Android asks for the microphone through the runtime.**
  `Crosstive.requestPermissions` shows the system prompt on the activity on
  screen. `startRecording` never asks; it fails with `permission-denied`.
- **The web reports no length for a fresh recording**, so `load` uses the
  length `stopRecording` measured for a `blob:` URL of the same page.
- **Verify:** the device checks in
  [`apps/example`](../../apps/example/README.md) on every platform. The
  recording cases need `microphone`, which the scripts arrange. The
  interruption case needs `recording-interruption`, which the iOS simulator
  cannot arrange: it receives no call.
