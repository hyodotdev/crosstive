---
title: Calendar
description: Add an event in the system's form, and read, add, and change the events in the device's calendars, in Swift and Kotlin.
generated: api calendar
---

```bash
npx crosstive add calendar
```

```ts
import { Calendar } from "@crosstive/calendar";

const startsAt = new Date(2026, 11, 24, 19, 0).getTime();

// The system's own form, filled in, for the user to save.
await Calendar.showNew({
  title: "Dinner",
  startsAt,
  endsAt: startsAt + 2 * 60 * 60 * 1000,
  location: "12 Main Street",
});
```

## Setup

- **iOS** requires three texts, which the system shows when it asks the user.
  `NSCalendarsFullAccessUsageDescription` is for the calendars on iOS 17 and
  later, and `NSCalendarsUsageDescription` on older versions. There the form of
  `showNew` also looks up guests in the contacts, and iOS stops an app without
  `NSContactsUsageDescription`. The build needs all three whatever you call.
- **Android** needs nothing from you: the build adds the permissions to
  read and change the calendars.

```json
{
  "ios": {
    "infoPlist": {
      "NSCalendarsFullAccessUsageDescription": "Show your free evenings.",
      "NSCalendarsUsageDescription": "Show your free evenings.",
      "NSContactsUsageDescription": "Show the names of the guests of an event."
    }
  }
}
```

Put this in `crosstive.json` and build the app again. In an app you maintain by
hand, `npx crosstive doctor` names what to add.

## Let the user add an event

`showNew(event)` opens the system's form. It needs no permission on Android and
on iOS 17 or later; on iOS 15 and 16 it asks for the calendars first, and fails
with `permission-denied` when the user refuses.

It returns `true` when the user saved the event and `false` when they did not.
Android does not tell, and returns `null`.

## Read and add events yourself

```tsx
import {
  Calendar,
  CalendarError,
  type CalendarEvent,
} from "@crosstive/calendar";
import { useState } from "react";
import { Button, Text } from "react-native";

const DAY = 24 * 60 * 60 * 1000;

export function ThisWeek() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    try {
      if ((await Calendar.requestPermission()) !== "granted") {
        setMessage("Allow the calendars in the settings.");
        return;
      }
      const now = Date.now();
      setEvents(await Calendar.events({ from: now, to: now + 7 * DAY }));
      setMessage(null);
    } catch (error) {
      if (!(error instanceof CalendarError)) throw error;
      setMessage(error.message);
    }
  };

  const add = async () => {
    const startsAt = Date.now() + DAY;
    try {
      const access = await Calendar.requestPermission();
      if (access !== "granted" && access !== "add-only") {
        setMessage("Allow the calendars in the settings.");
        return;
      }
      await Calendar.add({
        title: "Call the bank",
        startsAt,
        endsAt: startsAt + 15 * 60 * 1000,
        reminderMinutes: [10],
      });
      await load();
    } catch (error) {
      if (!(error instanceof CalendarError)) throw error;
      setMessage(error.message);
    }
  };

  return (
    <>
      <Button title="Show this week" onPress={load} />
      <Button title="Add an event" onPress={add} />
      {message && <Text>{message}</Text>}
      {events.map((event) => (
        <Text key={`${event.id} ${event.startsAt}`}>
          {event.firstDay ?? new Date(event.startsAt).toLocaleString()}{" "}
          {event.title}
        </Text>
      ))}
    </>
  );
}
```

Calendars are on iOS and Android only. In an app that also runs on the web or
Apple TV, show something else where `Platform.OS === "web" || Platform.isTV`.

`events` returns what is on between two moments, by start, at most four years
apart. A repeating event is there once for each time it happens, always with the
same `id`, so a list key needs `startsAt` too.

## The permission

`requestPermission()` asks the first time and returns the access after that;
Android asks once more after a refusal. `permission()` never asks. The answer is
a text, so compare it: `if ("denied")` is true too.

| Access      | Meaning                                                                        |
| ----------- | ------------------------------------------------------------------------------ |
| `granted`   | Read and change every event                                                    |
| `add-only`  | iOS 17 or later: only `add` works, into the default calendar                   |
| `denied`    | None. The user can change it in the settings (`Linking.openSettings()`)        |
| `not-asked` | The app has not asked, or the user closed Android's question without an answer |

## Calendars

`calendars()` returns every calendar on the device, with the one new events go
into first:

```ts
const [standard] = await Calendar.calendars();
const work = (await Calendar.calendars()).find(
  (calendar) => calendar.title === "Work" && calendar.writable,
);
await Calendar.add({ title: "Review", startsAt, endsAt, calendarId: work?.id });
```

Pass `calendarIds` to `events` to look in some of them only. A calendar with
`writable: false`, such as one with public holidays, is read-only.

`addCalendar` adds one of the app's own, which the user can hide or delete as a
whole. It also gives a device without an account a calendar to add events to:

```tsx
import { Calendar, CalendarError } from "@crosstive/calendar";
import { useState } from "react";
import { Button, Text } from "react-native";

const HOUR = 60 * 60 * 1000;

export function TrainingPlan() {
  const [calendarId, setCalendarId] = useState<string>();
  const [message, setMessage] = useState("");

  const attempt = async (action: () => Promise<void>) => {
    try {
      if ((await Calendar.requestPermission()) !== "granted") {
        setMessage("Allow the calendars in the settings.");
        return;
      }
      await action();
    } catch (error) {
      if (!(error instanceof CalendarError)) throw error;
      setMessage(error.message);
    }
  };

  const add = () =>
    attempt(async () => {
      const id = await Calendar.addCalendar({
        title: "Training",
        color: "#34A853",
      });
      // Keep the ID, such as with @crosstive/kv, to find the calendar again.
      setCalendarId(id);
      const startsAt = Date.now() + 24 * HOUR;
      await Calendar.add({
        title: "First run",
        startsAt,
        endsAt: startsAt + HOUR,
        calendarId: id,
      });
      setMessage("Added");
    });

  const remove = (id: string) =>
    attempt(async () => {
      // Its events go with it.
      await Calendar.removeCalendar(id);
      setCalendarId(undefined);
      setMessage("Removed");
    });

  return (
    <>
      {calendarId ? (
        <Button title="Remove my plan" onPress={() => remove(calendarId)} />
      ) : (
        <Button title="Add my plan" onPress={add} />
      )}
      <Text>{message}</Text>
    </>
  );
}
```

- **Where it is:** on iOS in the account of the default calendar, or on the
  device when there is none or it takes no calendar. On Android it is always on
  this device only.
- **`removeCalendar` deletes only a calendar this app added**, and fails with
  `read-only` for any other. On iOS a new installation of the app no longer
  knows which ones it added.

## All-day events

An event that lasts whole days has `firstDay` and `lastDay` instead of moments.
Both days belong to the event, and no time zone moves them:

```ts
await Calendar.add({
  title: "Holiday",
  firstDay: "2026-12-24",
  lastDay: "2026-12-26",
});
```

`events` returns the same days, and in `startsAt` and `endsAt` the midnights on
the device that they start and end at.

## Repeating events

```ts
// Every second week, ten times.
await Calendar.add({
  title: "Piano lesson",
  startsAt,
  endsAt,
  timeZone: "America/New_York",
  repeats: { every: "week", interval: 2, count: 10 },
});
```

- **Set `count` or `until`**, or neither for an event without an end. A time
  that starts exactly at `until` still happens.
- **`timeZone`** keeps the hour: this lesson stays at the same time in New York
  when the clocks change there. Without it the event uses the device's zone.
- **A month without the day**, such as February for the 31st, is skipped.

## Changing and deleting

`update(id, event)` changes only the fields you pass:

```ts
await Calendar.update(event.id, { title: "Dinner with Ada" });

// An empty text or list clears a field.
await Calendar.update(event.id, { notes: "", reminderMinutes: [] });

await Calendar.remove(event.id);
```

- **A time you leave out stays**: `endsAt` alone makes the event longer or
  shorter. To turn an all-day event into one with times, or back, pass both
  times or both days.
- **The `id` can change** when `calendarId` moves the event to another calendar.
  `update` returns the one to keep.

### One time of a repeating event

`events` returns each time with its own `startsAt`. Pass it as `at` to change or
delete that time alone, and add `following` for the later ones too:

```ts
import { Calendar, type CalendarEvent } from "@crosstive/calendar";

const HOUR = 60 * 60 * 1000;

/** Only this lesson is an hour later. */
export async function delay(event: CalendarEvent) {
  await Calendar.update(
    event.id,
    { startsAt: event.startsAt + HOUR, endsAt: event.endsAt + HOUR },
    { at: event.startsAt },
  );
}

/** Only this lesson is cancelled. */
export async function cancel(event: CalendarEvent) {
  await Calendar.remove(event.id, { at: event.startsAt });
}

/** This lesson and all later ones are in another room. Returns their `id`. */
export function moveToRoom(event: CalendarEvent, location: string) {
  return Calendar.update(
    event.id,
    { location },
    { at: event.startsAt, following: true },
  );
}
```

- **The times you pass** are those of the time at `at`. After you move it, its
  `at` is the new start.
- **With `following`** the earlier times stay as they are, and `update` returns
  the `id` of a new series for the rest. In it, times that were changed alone
  are like the others again, and on iOS the deleted ones are back. From then on
  the two series do not change together, except on iOS for an event with
  guests, or one that ends after a count and whose `repeats` is `null`.
- **`repeats`** needs `following`, or no `at`. **`calendarId`** takes no `at`.

### Every time

Without `at`, `update` and `remove` act on every time the event happens. It
keeps how it repeats and its time zone unless you pass `repeats` or `timeZone`.
Its times are those of its first time, which each event has in `seriesStartsAt`,
or in `seriesFirstDay` when it lasts all day:

```ts
const HOUR = 60 * 60 * 1000;

// Every time, one hour later.
const startsAt = event.seriesStartsAt + HOUR;
await Calendar.update(event.id, {
  startsAt,
  endsAt: startsAt + (event.endsAt - event.startsAt),
});

// Once instead of repeating: only the first time stays.
await Calendar.update(event.id, { repeats: { every: "day", count: 1 } });
```

`repeats` on an event tells how it repeats. It is `null` with `recurring: true`
for a way this module cannot write, such as every first Monday of a month;
`update` keeps that too.

When you move a series, what was deleted or changed alone depends on the system:

- **On Android** it moves along. One that got a time of its own keeps that time.
- **On iOS** every time is like the others again, and the deleted ones are back.

## Errors

A failed call rejects with a `CalendarError` and one of these codes. Closing the
form of `showNew` is no error.

| `code`              | When                                                                                                                          | What to do                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `permission-denied` | The user has not allowed the calendars, or only allowed adding events                                                         | Call `requestPermission`, or show how to allow          |
| `not-found`         | No event or calendar has the ID, or the event does not start at `at`                                                          | Load the events or calendars again                      |
| `read-only`         | The calendar takes no changes, the device has none that does, or the app did not add the one to remove                        | Choose one with `writable: true`, or call `addCalendar` |
| `busy`              | The app is not on screen, or the form is already open                                                                         | Call from a tap, once                                   |
| `invalid-input`     | A title, time, day, time zone, link, recurrence, or color is missing or wrong, or does not go with `at`. `message` says which | Correct the field                                       |
| `unavailable`       | The device has no calendar app                                                                                                | Hide the button                                         |
| `failed`            | The system reported a problem. `message` says which                                                                           | Show or report the message                              |

## Platform notes

- **Times are kept to the second.** Milliseconds within one are dropped.
- **`urlIOS` is iOS only.** Android has no field for it: put the link in `notes`.
- **`showNew` on Android** opens the calendar app, which has no way to receive
  reminders and may ignore `calendarId` and `timeZone`. The call returns when the
  user is back in your app.
- **Moving a repeating event to another calendar on Android** makes a copy
  there. Times that were changed alone are like the others again, and guests are
  not copied.
- **`showNew` on iOS** uses `calendarId` only when the app may read the
  calendars; the user can choose another one in the form.
- **Android names no default calendar.** The first one is the main calendar of
  an account that is shown in the calendar app. A device without an account may
  have none, and `add` fails with `read-only` until you call `addCalendar`.
- **Reminders** that an account sends as emails, or that depend on a place, are
  not in `reminderMinutes`.
- **The web** has no calendars: every call rejects with `unavailable`.
