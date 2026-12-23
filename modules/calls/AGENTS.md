# Calls Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Calls.

- **A push rings in Swift, not in JavaScript.** iOS ends an app that gets a call push
  and does not report a call before the handler returns, and stops sending pushes
  after a few of those. A push without a call reports one and ends it at once.
- **The app gets no event for what it did itself.** On iOS every change comes back
  through the provider's delegate, so the UUIDs of the app's own actions are kept.
- **Ids go back as the app wrote them.** The systems know a call by its UUID, so
  upper and lower case name the same call.
- **The module ends a call that rings for a minute**, because an app's JavaScript timers
  rest in the background. Not tried yet with a closed iPhone app, which iOS may suspend
  earlier.
- **The audio session is CallKit's.** The module sets its category, and never its
  activation.
- **Android shows no screen of its own** for the call of an app: only the
  notification. The app draws the screen, over the lock screen while a call lasts.
- **A `CallStyle` notification needs a full screen intent or a foreground service**,
  else Android throws. The intent spares the app a declaration in the Play Console.
- **The notification's answer button opens the app directly.** Android 12 refuses an
  activity that a receiver starts.
- **Verify** on a phone: the iOS simulator has no call screen (`facetime://` fails to
  open there), so the system ends a call once it is answered or dialed. It also gives no
  push address. The suite asks for `calls-stay` where a call has to go on.
- **`addCall` can time out on a busy emulator** (`CallException` 6), and Telecom then
  keeps the call it was adding. Every later `addCall` fails with 5, the limit of calls,
  until the emulator restarts.
