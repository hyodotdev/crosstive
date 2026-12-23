# Translator Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Translator.

- **iOS gives a session that may download only to a SwiftUI view on screen**, so
  `SessionView` adds an empty one until the work is done. From iOS 26 a session for
  languages that are installed needs no view.
- **iOS has no error for a user who refuses the download.** The module looks at the
  status again: a language still missing is `not-downloaded`.
- **Android downloads only while there is a connection**, since ML Kit waits for one
  without an end. ML Kit may still finish the download after the call failed.
- **ML Kit names some languages with former or macro codes** (`iw`, `in`, `tl`, `no`);
  `Tongue` maps them and tells traditional Chinese, which ML Kit cannot write.
- **A browser does not list its languages** and tells the size of nothing, so `languages`
  is empty there.
- **Verify:** the simulator has no languages. The cases with `translator-download` need a
  connection, and on iOS a person who accepts the download.
