# SpeechRecognition Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to SpeechRecognition.

- **Two recognizers on iOS**, behind `Recognizer`. From iOS 26 on it is
  `SpeechAnalyzer`, which works on the device only and downloads a language the
  first time. `SpeechTranscriber` is the better of its two modules and is
  missing on older devices, where `DictationTranscriber` takes over. Before iOS
  26, and where the device gets no model, such as the simulator, it is
  `SFSpeechRecognizer`. That one can start its text over after a pause:
  `Utterances` joins the parts.
- **`stop` runs on the JavaScript thread and can come while `listen` still begins**, so
  `stops` counts the calls and `listen` compares before it opens the microphone. The first
  `listen` in a language downloads its model on iOS, which `Starting` lets `stop` end.
- **iOS deactivates the audio session only when another app waits for it**, since that
  stops the sounds of Audio and Video for good.
- **Silence ends `listen` on iOS** by a timer in `Listening`, since neither
  recognizer does it. Android and browsers decide themselves.
- **Android's recognizer ends at each pause.** A continuous `listen` starts it
  again, and joins what each round heard. It wants the main thread for
  everything.
- **Google's recognizer answers `checkRecognitionSupport` twice**, first with an
  error, so `languages` waits for a list.
- **The permission** covers both questions of older iOS versions. From iOS 26
  on, the module asks for the microphone only, and for speech recognition just
  before it falls back to the older recognizer.
- **Verify:** the simulator of iOS 26.5 has no model for the new recognizer, and
  its older one fails with "Failed to initialize recognizer". `Recognizer.swift`,
  `Recording.swift`, and `Transcript.swift` import no UIKit, so they compile for
  macOS 26 too, where they transcribe a file made with `say`.
