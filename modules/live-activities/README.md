# @crosstive/live-activities

Keeps a delivery, a ride, or a timer in view outside the app: Live Activities on
the Lock Screen and in the Dynamic Island, and Live Updates on Android.
Implemented in Swift and Kotlin; the app writes no native code.

**Works on:** iOS, Android.

```ts
import { LiveActivities } from "@crosstive/live-activities";

export async function followOrder() {
  await LiveActivities.requestPermission();
  return LiveActivities.start({
    title: "On the way",
    text: "Mina picked up your order",
    shortText: "8 min",
    symbolIOS: "bicycle",
    progress: 0.5,
  });
}
```

## Install

```bash
npx crosstive add live-activities
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Examples and behavior are in the
[documentation](https://crosstive.hyo.dev/modules/live-activities). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/live-activities/generated/reference.md),
which is generated from the module's Rust spec.
