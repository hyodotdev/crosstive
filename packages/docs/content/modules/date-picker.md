---
title: DatePicker
description: The system's date and time pickers, as a modal picker and as a view in the screen, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api date-picker
---

```bash
npx crosstive add date-picker
```

```ts
import { DatePicker } from "@crosstive/date-picker";

const day = await DatePicker.pick({ mode: "date", value: "2026-12-22" });
// "2026-12-24", or null when the user cancelled
```

## Setup

Nothing. The pickers need no permission and no key. On Android the module
uses the platform's dialogs and widgets, so the app keeps its theme and adds
no dependency.

## Values are text, not `Date`

Every value is the text the user sees on the calendar and the clock, with no
time zone:

| Mode        | Form               | Example              |
| ----------- | ------------------ | -------------------- |
| `date`      | `YYYY-MM-DD`       | `"2026-12-22"`       |
| `time`      | `HH:mm`, 24 hours  | `"14:30"`            |
| `date-time` | `YYYY-MM-DDTHH:mm` | `"2026-12-22T14:30"` |

A birthday stays the same day wherever the phone travels, and a value sorts
and compares as plain text. Digits are always ASCII, whatever the language.
`value`, `minimum`, and `maximum` must be in the form of `mode`, or `pick`
rejects with `invalid-value`; so does a `minimum` after the `maximum`.

`new Date("2026-12-22")` is midnight in UTC, which is the day before in the
Americas. Convert with the device's clock instead:

```ts
// dateText.ts
const pad = (value: number, size = 2): string =>
  String(value).padStart(size, "0");

/** A Date as the module's text, read on the device's clock. */
export function toDateText(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toTimeText(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toDateTimeText(date: Date): string {
  return `${toDateText(date)}T${toTimeText(date)}`;
}

/** "2026-12-22" or "2026-12-22T14:30" as a Date at that time on the device's clock. */
export function fromText(text: string): Date {
  const [date = "", time = "00:00"] = text.split("T");
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hours, minutes);
}
```

Store a birthday or a due date as the text itself. Convert to a `Date` only
for a moment in time, such as a reminder; a time that the clock skips when
summer time starts then becomes the next one that exists.

## A birthday field

```tsx
import { DatePicker, DatePickerError } from "@crosstive/date-picker";
import { useState } from "react";
import { Button, Platform, Text } from "react-native";

import { toDateText } from "./dateText";

export function BirthdayField() {
  const [birthday, setBirthday] = useState<string | null>(null);

  const choose = async () => {
    try {
      const picked = await DatePicker.pick({
        mode: "date",
        value: birthday ?? "1990-01-01",
        minimum: "1900-01-01",
        maximum: toDateText(new Date()), // no birthdays in the future
        locale: "en-GB", // the day before the month
        title: "Birthday",
      });
      if (picked !== null) setBirthday(picked);
    } catch (error) {
      // busy: a picker is already open, or the app is not on screen.
      if (!(error instanceof DatePickerError) || error.code !== "busy")
        throw error;
    }
  };

  if (Platform.isTV) return null; // Apple TV has no date picker
  return (
    <>
      <Text>{birthday ?? "Not set"}</Text>
      <Button title="Choose your birthday" onPress={choose} />
    </>
  );
}
```

## A reminder time, and a date with a time

```ts
const time = await DatePicker.pick({
  mode: "time",
  value: "09:00",
  hour24: true, // a 24-hour clock whatever the user's setting
  minuteInterval: 5, // iOS only
  title: "Remind me at",
});

const at = await DatePicker.pick({
  mode: "date-time",
  minimum: toDateTimeText(new Date()),
  confirmText: "Schedule",
});
if (at !== null) scheduleReminder(fromText(at));
```

Android asks for `date-time` in two dialogs, the date and then the time.
Cancelling either returns `null`.

## A picker in the screen

`DatePickerView` shows the value you pass and reports the user's choice with
`onChanged`. Pass that value back to keep it:

```tsx
import { DatePickerView } from "@crosstive/date-picker";
import { useState } from "react";
import { Platform } from "react-native";

import { toDateText } from "./dateText";

export function DiaryDay() {
  const [day, setDay] = useState(() => toDateText(new Date()));
  return (
    <DatePickerView
      mode="date"
      display="wheels" // iOS: wheels; Android always shows its calendar
      value={day}
      maximum={toDateText(new Date())}
      accentColor="#E5484D"
      onChanged={({ value }) => setDay(value)}
      style={Platform.select({
        ios: { height: 216 },
        android: { height: 460 },
        default: { height: 40 },
      })}
    />
  );
}
```

The view takes its size from `style` and does not grow to fit. Give it at
least:

| Platform | Shows                              | Size                                                           |
| -------- | ---------------------------------- | -------------------------------------------------------------- |
| iOS      | `display="wheels"` (any mode)      | 216 pt high, 320 pt wide                                       |
| iOS      | `display="inline"`, `date`         | about 330 pt high; `date-time` about 370 pt                    |
| iOS      | `display="compact"`                | one line, 40 pt; the label keeps its width at the leading edge |
| Android  | the calendar (`date`, `date-time`) | about 350 × 460 dp in portrait                                 |
| Android  | the clock (`time`)                 | about 330 × 420 dp in portrait                                 |
| Web      | the browser's field                | one line, about 40 px                                          |

On Android a `date-time` view shows the calendar and keeps the time of
`value`. Props such as `mode`, `minimum`, or `locale` rebuild the picker;
`value` alone does not.

To refuse a choice, keep the old `value`: when `onChanged` brings no new
`value` within 250 ms, the view shows `value` again. It waits while the user
still holds or flicks a wheel, so it never pulls one out of their hand.

On the web the user can type a value outside `minimum` and `maximum`. It is moved
into range, and reported, on Enter or when the field loses focus.

## Errors

| Code            | When                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `busy`          | A picker is already open, or the app is in the background or has no screen to show it on                                                                               |
| `not-allowed`   | On the web, `pick` was called outside the user's tap or key press, the only time a browser opens its picker                                                            |
| `invalid-value` | `value`, `minimum`, or `maximum` is not in the form of `mode`, `minimum` is after `maximum`, or `minuteInterval` does not divide 60 or is above 30; `message` names it |
| `unavailable`   | On Apple TV and other platforms the spec does not list                                                                                                                 |

A view with an invalid prop keeps what it showed and logs a warning.

## What each option does where

| Option                      | iOS                                          | Android                                                                | Web                                                        |
| --------------------------- | -------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------- |
| `minimum`, `maximum`        | Wheels stop at them                          | The calendar stops at them; a time is moved into range after the clock | The browser greys out days; the answer is moved into range |
| `locale`                    | Names and field order                        | Names and the dialog's buttons                                         | No effect: browsers use their own language                 |
| `hour24`                    | Yes, through the locale's hour cycle         | Yes                                                                    | No effect: the browser follows its own setting             |
| `minuteInterval`            | Yes                                          | No effect                                                              | No effect                                                  |
| `title`                     | In the bar above the wheels                  | Above the dialog                                                       | No effect                                                  |
| `confirmText`, `cancelText` | Yes; the system's Done and Cancel unless set | Yes; the system's OK and Cancel unless set                             | No effect                                                  |
| `appearance`                | Yes                                          | The platform's light or dark overlay on the app's theme                | Sets the field's `color-scheme`                            |
| `accentColor` (view)        | Yes                                          | No effect: set `colorAccent` in the app's theme                        | Sets the field's `accent-color`                            |
| `display` (view)            | Yes                                          | No effect                                                              | No effect                                                  |

`hour24` left out follows the device's 12 or 24-hour setting, also when
`locale` is set.

## Platform notes

- **iOS** shows a sheet as tall as its wheels. On iPad it is a popover in the
  middle of the screen. A swipe down or a tap outside returns `null`.
- **A `date-time` value is read in the device's time zone.** A time that the
  clock skips, such as `2026-03-08T02:30` in New York, shows as the next time
  that exists, `03:30`. A `time` has no date and is never moved.
- **Android** uses the platform's `DatePickerDialog` and `TimePickerDialog`,
  so it needs no Material theme. Back or a tap outside returns `null`, and so
  does the app's screen going away while a dialog is open.
- **On the web** call `pick` from a tap or a key press; a browser opens its
  picker at no other time, and the call rejects with `not-allowed` otherwise.
  Browsers report nothing when their picker closes without a choice, so `pick`
  returns `null` when the field loses focus: at the user's next tap or key
  press, or on Escape. A `date-time` choice also arrives then, because the
  browser reports the date and the time separately.
- **Reloading the JavaScript** closes an open picker.

## Coming from `@react-native-community/datetimepicker`

- Values are text without a time zone, not `Date` objects, and there are no
  time zone props. Use the helpers above at the edges.
- `pick` is one promise on iOS, Android, and the web, and `null` means
  cancelled. There is no `DateTimePickerAndroid.open` and no `dismissed`
  event; iOS gets a modal picker of its own.
- `date-time` works on Android, as two dialogs in one call.
- `locale` and `hour24` work on iOS and Android, where `locale` was iOS only
  and `is24Hour` Android only.
- `DatePickerView` is always controlled, and `onChanged` gives the new value
  only.
- Not offered: the countdown mode, `textColor`, the first day of the week,
  a neutral button, and Material 3 dialogs on Android.
