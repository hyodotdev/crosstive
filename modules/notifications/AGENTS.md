# Notifications Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Notifications.

- **iOS never sets `UNUserNotificationCenter.delegate`.** The app template
  makes `AppEvents` the delegate, and the module subscribes in `init` (on the
  main thread): `onNotification` answers how to show a notification in front
  from `setForegroundPresentation`, `onResponse` gives the taps, and
  `onDeviceToken` the APNs token for `pushTokenIOS`. Other modules may
  subscribe to the same events; `AppEvents` combines their answers.
- **Taps wait for the first `opened` stream or flow.** `AppEvents` (iOS) and
  `Crosstive.onIntent` (Android) hand the taps from before the module started,
  including the one that launched the app, to their first subscriber; the
  module keeps them until JavaScript listens.
- **Android routes taps through the launcher activity.** The notification's
  intent carries `crosstive.notification.*` extras, and `Crosstive.onIntent`
  hands it back. An intent with `google.message_id` is a tap on a Firebase
  notification the system showed. An intent repeated from the recent apps is
  ignored, and handled extras are removed so an intent is reported once.
- **Android scheduling is inexact** (`AlarmManager.setAndAllowWhileIdle`), so
  no exact-alarm permission is needed. Scheduled notifications are kept in
  SharedPreferences `crosstive.notifications`; `NotificationReceiver` posts
  them when the alarm fires and sets the alarms again after a reboot or an app
  update. The module also restores them when it starts, because a force stop
  clears the alarms. `Notifier` is shared by the module and the receiver.
- **An alarm posts within the receiver's time.** `goAsync` gives about 10
  seconds, so an alarm waits at most 5 seconds in all for an `https`
  picture (the connection is closed then) and posts without it after that;
  `show` waits 15. The record is removed only after `notify`, so
  `scheduled()` lists it until it shows, and a process that ends first
  leaves it for the next restore. A restore posts every due
  notification at once, for the same deadline. An id posts once even when a
  restore and its alarm fire it together (`Notifier.firing`).
- **`LatestCall` lets the last call for an id win.** `show` and `schedule` wait
  for a picture, and must not show what `cancel` removed meanwhile. iOS adds
  and removes on its own time, so there an add looks again when it is done.
- **Android `permission` on 13 and later** cannot tell "not asked" from "said
  no", so the module remembers that it asked.
- **The badge on Android** is a number the module stores and passes to the
  next notification's `setNumber`; most launchers show a dot.
- **iOS attachments** are copies in the temporary directory, because iOS moves
  the file it is given.
- **Verify:** the device checks in
  [`apps/example`](../../apps/example/README.md). Cases that show
  notifications need `notifications`: the app may show notifications.
