# Alarms Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Alarms.

- **AlarmKit knows alarms by a UUID only.** `AlarmBook` derives it from the app's `id`,
  and keeps the `id` and the title in `EarlyState`, since a push may start the app
  before the first unlock.
- **A timer and a snooze need the extension.** Without one iOS may drop the alarm. It
  draws the time that is left; iOS itself draws an alarm that rings.
- **`CrosstiveAlarm` is compiled into the app and the extension.** Its name and fields
  must be the same in both.
- **On Android everything goes through `AlarmBook`,** which keeps an alarm before it
  sets it. The receiver, the service, and the screen run without the module.
- **`setAlarmClock` and nothing weaker:** the others may come minutes late.
- **The service has the type `systemExempted`,** which Android allows an app that may
  set exact alarms, and which the Play Console asks no declaration for.
- **A restart, an update, a force stop, and the user's word for alarms clear them all.**
  `restore` sets them again, also when the module starts, and a new clock or time zone
  moves those with a time of the day.
- **A timer and a snooze store their end on the clock that runs since the restart,**
  with the number of that restart, so a changed wall clock does not move them.
- **A weekly alarm that snoozes keeps its later days on Android:** the notification's
  stop button ends the snooze only, and there is no pause button.
- **The ringing service stops with its newest start,** or it would end an alarm that
  began to ring in between.
- **Verify** with the phone locked and the app closed, and on Android also after a
  restart.
