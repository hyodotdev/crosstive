---
title: Calendar
description: A month or a week to choose a day from, with dots, badges, and pages to swipe.
generated: ui Calendar, props Calendar
---

## Know what a day is

A day is a string such as `"2027-03-14"`, so it does not depend on a time zone.
`onChange` gives that key beside a `Date`. Store the key.

## Mark days

`markers` maps days to dots, a badge, or colors.

```tsx
<Calendar
  markers={{
    "2027-03-14": { dots: [{ key: "run", color: "#3374D6" }] },
    "2027-03-20": { badgeText: "3" },
  }}
/>
```

## Limit what can be chosen

`minDate` and `maxDate` set the range, and `disabledDates` or `isDateDisabled`
close single days. `onDisabledDayPress` lets you say why.

## Switch to a week

`defaultMode="week"` starts with one row. With a `ref`, `setMode` folds the
month into that row and opens it again.

```tsx
import { Calendar, type CalendarRef } from "@crosstive/ui/calendar";

const calendar = useRef<CalendarRef>(null);

<Calendar ref={calendar} defaultMode="week" />
<Button text="Month" onPress={() => calendar.current?.setMode("month")} />
```

## Draw the days yourself

`renderDay` gets the day, its state, and the colors of the calendar. The cell
stays pressable and keeps its name for a screen reader.
