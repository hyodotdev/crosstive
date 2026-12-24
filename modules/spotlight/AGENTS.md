# Spotlight Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Spotlight.

- **iOS removes an item after a month** unless it has a date, so items without
  `expires_at_ms` get one that never comes.
- **A chosen result arrives as an `NSUserActivity`.** The app template hands each
  one to `AppEvents.didContinue`, also the one that started the app.
- **`LatestCall` lets the last call win.** `set` waits for its pictures, and must not
  bring back an item that `remove` or `removeAll` deleted meanwhile.
- **`CoreSpotlightContinuation` in `Info.plist`** adds "Search in App" to the
  results. `crosstive-module.json` sets it.
- **Verify:** on the simulator, set items, pull down on the Home Screen, search for
  one, and tap it, once while the app is open and once after `simctl terminate`.
