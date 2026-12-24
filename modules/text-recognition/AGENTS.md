# Text Recognition Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to TextRecognition.

- **iOS matches languages itself.** Vision takes only the tags it lists, such as
  `ko-KR`, and fails with others, so `Tongues` finds the one an app or the device
  means by `ko`.
- **Android has one reader for each script**, each of which also reads Latin letters.
  `Script` holds the languages of ML Kit's documentation, since it has no call that
  lists them.
- **Android waits for the model itself.** The first `process` would fail with "Waiting
  for the text recognition model to be downloaded", so `Models` installs it first.
- **`text` joins the lines** on both platforms, since ML Kit's own text has the same
  breaks and Vision has none.
