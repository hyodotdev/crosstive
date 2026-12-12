# TrackingTransparency Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to TrackingTransparency.

- **iOS shows the prompt only while the app is active.** Asked at another
  moment, it answers `undetermined` without a prompt. The module does not
  wait, so the app decides when to ask.
