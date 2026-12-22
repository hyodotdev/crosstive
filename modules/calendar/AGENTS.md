# Calendar Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Calendar.

- **One set of rules for an event** lives in `ios/EventPlan.swift` and
  `android/EventPlan.kt`, which use no system calendar API: times, days, time
  zones, recurrences, and searches. They run before the permission is looked at;
  what depends on the event an update changes runs after it is read.
  Change both together and compare them over the same inputs, with zones that
  change their clocks at midnight (`America/Havana`, `Asia/Beirut`,
  `Africa/Cairo`) and one that skipped a day (`Pacific/Apia`, 2011-12-30).
- **Days.** The spec's last day is inside the event. iOS stores the last second
  of it; Android stores midnights in UTC and the midnight after it. A day starts
  at its first moment in the device's zone, which is not always 0:00.
- **`java.time` is not used**: it needs Android 8 or desugaring in the app.
- **Android stores an end or a duration**, never both: `DTEND` for one event,
  `DURATION` for a repeating one. An update that changes the times, the zone, or
  the recurrence writes every time column, so nothing of the old form stays.
- **An update keeps what is left out**, as in Contacts. A count of 1 is written
  as no recurrence, which is how a series becomes one event.
- **`repeats` is `null` for a rule the spec cannot hold**, and an update never
  writes that rule again. Servers name the day of the start in a simple rule
  (`FREQ=WEEKLY;BYDAY=TU`); that one is read as simple, and written again
  without the day when the start moves to another one.
- **Times deleted or changed alone on Android** are in `EXDATE`, or in rows of
  their own with `ORIGINAL_ID` and `ORIGINAL_INSTANCE_TIME`. When a series
  moves, `EventWriter.kt` moves both in the same batch, by the same distance on
  the clock, so they match across a change of the clocks. A monthly or yearly
  series moved by whole months can miss them, since months differ in length. A
  series that ends or goes takes these rows with it: the provider leaves some
  behind.
- **A series without a `_SYNC_ID`** (a local calendar, or before the first sync)
  hides no time for such a row, since the provider matches the two by that ID.
  The module then also puts the time into `EXDATE`. A write to such a series
  drops the changed times from `Instances`, so `refresh` writes them once more.
- **"This and the following" on Android** ends the old series with `UNTIL` and
  adds a new one, as the calendar app does. The provider's own way through
  `CONTENT_EXCEPTION_URI` with a rule is not used: it stops on an event without
  a status. A `COUNT` is split by the times that are over, deleted ones too.
- **"This and the following" on iOS** saves a copy as a new series and ends the
  old one. EventKit's own split, `EKSpan.futureEvents`, keeps both parts tied:
  moving or deleting the first one reaches the second, and a time changed alone
  is there twice. Only an event with guests, whom an app cannot copy, and a
  counted rule the spec cannot hold still go that way. A time changed alone
  starts the new series as the series has it, at `occurrenceDate`.
- **A series starts at its first time.** iOS returns that one from
  `event(withIdentifier:)`, Android stores it as `DTSTART`.
- **Reminders the module does not show stay**: alarms at a place on iOS, emails
  and text messages on Android.
- **Whole seconds.** EventKit drops the milliseconds of a time, and so does
  `EventPlan.kt`.
- **Searches filter again.** EventKit and `Instances` treat the borders
  differently, and Android compares all-day events in UTC. Both search a little
  wider and keep what `EventPlan.touches` accepts: an event that ends as the
  range starts is out, one that starts as it ends is in.
- **iOS cuts a search after four years**, measured in calendar years, so a long
  search runs in parts of 1000 days and drops what both parts hold.
- **One ID per series.** iOS adds `/RID=` to the ID of a time the user changed
  alone, and Android makes it an event of its own with `ORIGINAL_ID`. Both are
  returned with the ID of the series.
- **Another calendar means another event.** EventKit gives a moved event a new
  ID, and an Android account cannot follow it, so Android adds a copy and
  deletes the old one in one batch. Deleted times stay deleted in the copy, and
  ones changed alone are like the others again.
- **Calendars of the app.** Only these can be removed. Android marks them itself:
  the account type is `LOCAL` and its name the app's package. EventKit has no
  such mark, so their IDs are in `UserDefaults`; an account may give a calendar
  another ID after a full sync, and it then counts as someone else's.
- **The default calendar.** Android names none: the module takes a writable one,
  an account's own (`IS_PRIMARY`) and shown ones first, and a local one last.
- **`NSContactsUsageDescription`** is required because the form runs inside the
  app before iOS 17 and looks up guests; Apple's "Accessing the event store"
  says an app without it stops.
- **iOS access.** `showNew` needs none from iOS 17, where the form runs outside
  the app. Before it the form shows an empty page without access, so the module
  asks. With add-only access `add` works for the default calendar and everything
  else is `permission-denied`.
- **The iOS store is made again when the access changes**, since one made with
  add-only access stays empty after the user allows all. A save that failed resets it, or the next save
  would write the failed change.
- **iOS screens answer however they go**: the form owns its delegate, which
  replies when it is let go, so a form the app dismisses from code settles too.
- **Android `showNew`** returns `null` always: `ACTION_INSERT` has no result. It
  waits for the user as Composer does: an activity result comes at once from an
  app in its own task.
  The intent has no extra for reminders.
- **Verify:** type-check Swift for iOS 15.1 and 27.0, compile Kotlin against
  android.jar, then the module's conformance suite on a device. Cases that write
  need `calendar`, use the title `Zqcrosstive check` in February and March 2031,
  and need a writable calendar, which an emulator without an account lacks. A
  case that failed half way leaves its event behind.
