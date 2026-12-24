# @crosstive/alarms

Alarms and timers for a React Native app that ring like the phone's own clock: also
when the app is closed, the phone is locked, or its sound is off. AlarmKit in Swift, on
iOS 26 and later, and exact alarms in Kotlin.

**Works on:** iOS, Android.

```ts
import { Alarms } from "@crosstive/alarms";

/** Rings at 6:30 on workdays. */
export async function wakeMeUp() {
  if ((await Alarms.requestPermission()) !== "granted") return;
  await Alarms.setAlarm(
    { id: "morning", title: "Wake up", snoozeMinutes: 9 },
    {
      hour: 6,
      minute: 30,
      weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    },
  );
}
```

## Install

```bash
npx crosstive add alarms
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/alarms). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/alarms/generated/reference.md),
which is generated from the module's Rust spec.
