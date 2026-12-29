# Video Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Video, a module whose only surface is the
`Video` view.

- **Props come whole and change one at a time.** Each platform compares the
  new props with the last and applies only what changed. A new `source` or
  `headers` or `kind` starts over; `paused` and `rate` are applied only then or when
  they change, so a pause, a start, or a speed from the system's controls stays. A prop that is cleared goes back to the
  default its spec doc names (`rate` to `1`, and so on), never keeps its last value.
- **Events stop with the view.** iOS replaces `events` when the view leaves
  its superview for good; Android sends nothing while the view is detached
  (`emit`); the web clears its handlers on unmount.
- **`kind` decides how a source is read**, or the URL's ending when it is
  unset (`.m3u8`/`.m3u` HLS, `.mpd` DASH, anything else a file). iOS picks
  `HeaderLoader` or the stream options by it and, from iOS 17, sets
  `AVURLAssetOverrideMIMETypeKey` for HLS; Android sets the `MediaItem` MIME
  type; the web picks native playback or hls.js. DASH fails at once on iOS,
  tvOS, and browsers that cannot play it.
- **`progressed` runs on its own clock** (a `Timer`, a main
  `Handler`, `setInterval`) and only in state `playing`.
- **A seek before the video is ready** is kept and applied once it is, and
  only the last of several seeks reports `seeked`. On iOS that includes a seek
  made while the `startPositionMs` seek is on its way.
- **`loaded` comes once per source.** Only a new source forgets it, a pending
  seek, and the position to resume at; reloading the same source on Android
  after the view came back to a window does not.
- **iOS** uses one AVPlayer: an AVPlayerLayer-backed view without `controls`,
  an embedded AVPlayerViewController with them, and a second
  AVPlayerViewController on the same player for `enterFullscreen` (the
  embedded one has no public call to enter full screen).
  `AVURLAssetHTTPHeaderFieldsKey` is not public, so a progressive file with
  headers goes through `HeaderLoader`, an `AVAssetResourceLoaderDelegate` on a
  custom scheme; HLS gets only the public cookie and user-agent options.
  `PlaybackSession` counts the views that hold the shared audio session.
- **Credentials stay with their origin.** On a redirect, `HeaderLoader` on iOS and
  `HeaderSource` on Android keep `Authorization` and `Cookie` from another origin,
  as `fetch` does. Media3's own HTTP source sends every header on, so Android uses it
  only without those two.
  The files a playlist names get every header, wherever they are, as with hls.js.
- **Android** makes its ExoPlayer when the view is attached and releases it
  when the view is detached. `Resume` keeps the position, whether it played, the
  speed, and whether it had ended; props that change meanwhile win over it. An
  ended video is loaded again at its end with `stillEnded`, so that `ended` is not
  sent twice. Full screen moves the
  `PlayerView` into a dialog; Picture in Picture moves it into the activity's
  content. Every move detaches it from its actual parent first, and leaving
  full screen moves it back before the dialog is dismissed (a dismiss listener
  runs later). Closing the Picture in Picture window stops the activity, so the
  sound stops unless `playsInBackground`, and returning to the app plays
  again, as after any other stop. An ended ExoPlayer ignores
  `playWhenReady`, so `paused` turning `false` there seeks to the start; it
  also draws nothing on a new surface, so `lastFrame`, a copy taken when the
  video ends, covers it after a move or a return to the app. One that ends in the
  background has no surface to copy and stays black. A `null` source
  stops the player before clearing it, so no `ended` follows. The manifest
  marks `${applicationId}.MainActivity` with `supportsPictureInPicture`,
  which is the template's activity.
- **`nowPlaying` belongs to the video that started last**, so each platform keeps
  one owner for the whole app: `NowPlaying` on iOS, `Controls` with a
  `MediaSessionService` on Android, and `controlled` on the web. Going on after a
  wait for the network is no start.
- **Nothing starts where nobody sees it.** Without `playsInBackground`, a video that
  gets ready or unpaused while the app is away waits for its return: `applyPlayback`
  on iOS, `mustWait` on Android and the web. On iOS one whose view is off the window
  waits too; full screen and Picture in Picture play on. What the leave paused plays
  again on return, also when the user had started it with `paused` set.
- **The system's controls on iOS** restart an ended video without a callback, so
  `refreshState` clears `atEnd` once the player plays from before the end.
- **The web** plays HLS natively or through the app's `globalThis.Hls`
  (hls.js), never a bundled copy, and fetches a progressive file with headers
  into a `blob:` URI.
- **Verify:** Swift type-checks for iOS and tvOS 15.1 and the newest SDK,
  Kotlin compiles with `-Werror` against Media3, `tsc` on `web/`, then the
  view checks in [`apps/example`](../../apps/example/README.md) on a device:
  autoplay, `paused` toggles, a source change, seek before load, `repeats`
  without `ended`, full screen in and out, Picture in Picture, background
  pause, and removal while playing.
