# Speech Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Speech.

- **The module keeps its own queue** of the ids `speak` returned, on every
  platform, and decides the events from it. `stop` and `interrupt` empty it
  and emit `stopped` for each id in order themselves; a late callback of the
  engine for an id that is no longer queued is ignored. So every text ends
  with exactly one of `finished`, `stopped`, or `failed`, whether or not the
  engine reports cancelled texts that never started.
- **Options are checked before anything is queued**, with the same ranges and
  messages on every platform, so `invalid-input` needs no engine.
- **iOS and tvOS:** one `AVSpeechSynthesizer` on the main actor with
  `usesApplicationAudioSession = false`, so it mixes and ducks in a session of
  its own and never changes the session `modules/audio` sets up. Delegate
  callbacks may come on any thread; they are moved to the main queue, which
  keeps their order, and name an utterance by `ObjectIdentifier`. Dropped
  utterances stay referenced until a later one starts, so a late callback
  cannot match a new utterance at a reused address. The rate mapping is in
  `Request.rate`. After `mediaServicesWereResetNotification` the synthesizer
  is replaced and every queued text ends with `failed`.
- **Android:** `TextToSpeech` copies its voice, rate, and pitch into each
  request when `speak` is called (see `TextToSpeech.getParams` in AOSP), so
  `engineLock` makes setting them and queuing one step, and a queued text keeps
  its options. The voice is set only when it changes, since that loads it.
  The module holds transient audio focus that lets others duck while its
  queue is not empty, from Android 8. `pause` stops, as the spec says. A
  reload shuts the engine down; the next call connects again. `<queries>` for
  `TTS_SERVICE` in `android/AndroidManifest.xml` lets Android 11 and later
  find the engine.
- **The web** runs members through one promise chain, since `speak` may wait
  for `voiceschanged`. A page the user has not interacted with gets `failed`
  at once, because Safari stays silent without an error there.
- **Verify:** the suite checks validation, `voice-not-found`, and the queue
  rules without a person. The cases that read aloud need `speech-engine`; the
  `stopped` case needs `speech-stop` (the host calls `stop` about a second
  after the case starts), because a call step cannot subscribe before the call
  it waits for. The web `failed` case needs `page-without-interaction`: the
  host runs it before anyone taps the page. A media services reset (iOS) and an engine
  that dies (Android) need a broken device and are not in the suite.
