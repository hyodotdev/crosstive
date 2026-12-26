---
title: TimePicker
description: Fields for the hour and the minute, in the order and the hour cycle of the language.
generated: ui TimePicker, props TimePicker
---

## Follow the language

Without `locale` the picker uses the language of the device. In American
English it has 12 hours with AM and PM; in German it has 24. `hourCycle`
overrides that.

## Store the time

`value` and `onChange` use a `Date`. Only its hours and minutes change; the day
stays. `onChange` runs when what is typed is a valid time.

```tsx
<TimePicker value={startsAt} onChange={setStartsAt} />
```

To choose the day, use a [calendar](/ui/calendar).
