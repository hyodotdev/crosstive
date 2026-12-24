# @crosstive/health

Reads and writes the health data that the user keeps on the phone, in Apple
Health and in Health Connect. Implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { Platform } from "react-native";
import { Health } from "@crosstive/health";

export async function stepsToday() {
  if (Platform.OS === "web" || Platform.isTV) return null;
  await Health.requestPermission({ read: ["steps"] });
  const midnight = new Date().setHours(0, 0, 0, 0);
  return Health.total("steps", { start: midnight });
}
```

## Install

```bash
npx crosstive add health
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/health). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/health/generated/reference.md),
which is generated from the module's Rust spec.
