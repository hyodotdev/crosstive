# ShareReceiver Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to ShareReceiver.

- **On iOS a share sheet starts an extension, not the app.** The build makes the
  target from `ios.extension` in `crosstive-module.json`. `ios-extension/` runs
  there and has no access to the app's code; `ios/StoredShare.swift` is compiled
  into both.
- **The extension writes `share.json` last**, so the app never takes a share that
  is still being copied.
- **The extension also posts a Darwin notification,** since the app beside another one on
  an iPad is active already and gets no `didBecomeActive`.
- **The extension opens the app through the application above it** in the
  responder chain. iOS has no call for this. When it stops working, the share
  still arrives at the next start of the app.
- **On Android never read a `file://` URI or one of the app's own providers**:
  another app could name a private file of this one.
- **Links and texts are told apart by the same rule** on both platforms; change
  both together.
- **Verify:** share a photo, a page, and a text to the app while it is closed and
  while it runs, and check that `received` fires once for each.
