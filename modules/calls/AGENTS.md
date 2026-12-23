# Calls Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Calls.

- **A push rings in Swift, not in JavaScript.** iOS ends an app that gets a call push
  and does not report a call before the handler returns, and stops sending pushes
  after a few of those. A push without a call reports one and ends it at once.
- **The app gets no event for what it did itself.** On iOS every change comes back
  through the provider's delegate, so the UUIDs of the app's own actions are kept.
- **The audio session is CallKit's.** The module sets its category, and never its
  activation.
- **Android shows no screen of its own** for the call of an app: only the
  notification. The app draws the screen, over the lock screen while a call lasts.
- **A `CallStyle` notification needs a full screen intent or a foreground service**,
  else Android throws. The intent spares the app a declaration in the Play Console.
- **The notification's answer button opens the app directly.** Android 12 refuses an
  activity that a receiver starts.
- **Verify** on a phone: the iOS simulator takes the calls but does not show them the
  same way, and gives no push address.
