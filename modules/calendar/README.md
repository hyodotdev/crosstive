# @crosstive/calendar

The events in the device's calendars: read, add, and change them, and let the user add one in the system's own form. Implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { Calendar } from "@crosstive/calendar";

await Calendar.showNew({
  title: "Dinner",
  startsAt: Date.now() + 3_600_000,
  endsAt: Date.now() + 7_200_000,
});
```

## Install

```bash
npx crosstive add calendar
npm install
```

Set `NSCalendarsFullAccessUsageDescription`, `NSCalendarsUsageDescription`, and
`NSContactsUsageDescription` under `ios.infoPlist` in `crosstive.json`.

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/calendar). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/calendar/generated/reference.md),
which is generated from the module's Rust spec.
