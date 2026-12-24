# TrackingTransparency Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to TrackingTransparency.

- **iOS shows the prompt only while the app is active.** Asked at another
  moment, it answers `not-asked` without a prompt. The module waits up to two
  seconds for that, which covers a call right after another question.
