---
title: Health
description: Reads and writes the health data that the user keeps on the phone, in Apple Health and Health Connect. Implemented in Swift and Kotlin.
generated: api health
---

```bash
npx crosstive add health
```

```tsx
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { Health } from "@crosstive/health";

export function StepsToday() {
  const [steps, setSteps] = useState<number | null>(null);

  useEffect(() => {
    Health.requestPermission({ read: ["steps"] })
      .then(() =>
        Health.total("steps", { start: new Date().setHours(0, 0, 0, 0) }),
      )
      .then(setSteps)
      .catch(console.warn);
  }, []);

  return <Text>{steps === null ? "No steps yet" : `${steps} steps`}</Text>;
}
```

## Setup

### iOS

Set the capability and two texts in `crosstive.json`, then build the app again.
iOS shows the texts when it asks, and needs both even if you only read:

```json
{
  "ios": {
    "entitlements": { "com.apple.developer.healthkit": true },
    "infoPlist": {
      "NSHealthShareUsageDescription": "Your steps and workouts fill your diary.",
      "NSHealthUpdateUsageDescription": "Workouts you record here appear in Health."
    }
  }
}
```

### Android

Name the permission of each kind that you use, and the link to your privacy
policy, which Health Connect opens when the user wants to read it:

```json
{
  "android": {
    "permissions": [
      "android.permission.health.READ_STEPS",
      "android.permission.health.READ_EXERCISE",
      "android.permission.health.WRITE_EXERCISE"
    ],
    "values": {
      "health_privacy_policy": "https://example.com/privacy"
    }
  }
}
```

`requestPermission` fails with `not-configured` and names what is missing. Google
Play asks you to explain each permission in the Play Console before it
publishes the app.

| Kind                     | Permission to read, and with `WRITE` to add             |
| ------------------------ | ------------------------------------------------------- |
| `steps`                  | `android.permission.health.READ_STEPS`                  |
| `distance`               | `android.permission.health.READ_DISTANCE`               |
| `active-energy`          | `android.permission.health.READ_ACTIVE_CALORIES_BURNED` |
| `floors`                 | `android.permission.health.READ_FLOORS_CLIMBED`         |
| `heart-rate`             | `android.permission.health.READ_HEART_RATE`             |
| `resting-heart-rate`     | `android.permission.health.READ_RESTING_HEART_RATE`     |
| `heart-rate-variability` | `android.permission.health.READ_HEART_RATE_VARIABILITY` |
| `blood-oxygen`           | `android.permission.health.READ_OXYGEN_SATURATION`      |
| `respiratory-rate`       | `android.permission.health.READ_RESPIRATORY_RATE`       |
| `body-temperature`       | `android.permission.health.READ_BODY_TEMPERATURE`       |
| `blood-glucose`          | `android.permission.health.READ_BLOOD_GLUCOSE`          |
| `weight`                 | `android.permission.health.READ_WEIGHT`                 |
| `height`                 | `android.permission.health.READ_HEIGHT`                 |
| `body-fat`               | `android.permission.health.READ_BODY_FAT`               |
| `water`                  | `android.permission.health.READ_HYDRATION`              |
| `sleep`                  | `android.permission.health.READ_SLEEP`                  |
| `workouts`               | `android.permission.health.READ_EXERCISE`               |

## Is there health data?

```ts
const state = await Health.state();
if (state === "needs-install" && Platform.OS === "android") {
  Health.openSettingsAndroid(); // Google Play, to install Health Connect
}
```

iPhones always have it, and Android from version 14. On Android 9 to 13 the user
installs Health Connect from Google Play. On a phone or iPad without health data the
state is `unavailable`. On the web and Apple TV the call itself fails with
`unavailable`.

## Ask the user

Ask for all kinds of one feature at once, when the user opens it:

```ts
await Health.requestPermission({
  read: ["steps", "heart-rate", "sleep"],
  write: ["workouts"],
});
```

The call resolves when the system's screen closes, whatever the user chose. iOS
never tells an app that it may not read, because that would say something about
the user: `permission("steps", "read")` is `unknown`, and a read finds nothing.
Treat it as no data. Android and writing answer `granted` or `denied`.

On Android, `openSettingsAndroid` opens Health Connect, where the user changes the
answer. On iOS the user does it in the Health app, under their profile.

## Read a number

`total` gives one number for a time, and `totals` one for each hour, day, week, or
month of it, ready for a chart:

```ts
const week = { start: new Date().setHours(0, 0, 0, 0) - 6 * 86_400_000 };
const days = await Health.totals("steps", week, "day");
for (const { start, value } of days) {
  console.log(new Date(start).toDateString(), value ?? "no data");
}
```

What adds up, such as steps and water, is summed. The rest, such as the heart rate
and the weight, is averaged. A phone and a watch that counted the same steps
count once, so do not add up `samples` yourself.

The first and the last part cover only what lies in the time you ask for: from 15:00,
the first `day` holds what came after 15:00.

The unit of each kind is in the [reference](#types): meters, kilocalories,
kilograms, degrees Celsius, beats a minute.

## Read each measurement

```ts
const [latest] = await Health.samples("weight", { start: 0 }, 1);
console.log(latest?.value, "kg, from", latest?.source);
```

The newest comes first, and each one that starts in the time counts. Give a
`limit` for a long time: a watch measures the heart rate hundreds of times a day.

## Add and remove

```ts
await Health.requestPermission({ write: ["water"] });
const now = Date.now();
const [glass] = await Health.add("water", [
  { value: 0.25, start: now - 1000, end: now },
]);
await Health.remove("water", [glass]);
```

Give an `end` to what adds up; Android refuses it without. iOS limits how long one
measurement of some kinds may take, and `add` fails with `invalid-input` for a longer one: add
the steps of a month day by day. An app removes only what
it added itself.

## Sleep

`sleep` returns the parts of each night, the oldest first. One that a watch did not
divide into stages is one part of the kind `asleep`:

```ts
const night = await Health.sleep({ start: Date.now() - 86_400_000 });
const deep = night
  .filter(({ kind }) => kind === "deep")
  .reduce((sum, { start, end }) => sum + end - start, 0);
console.log(Math.round(deep / 60_000), "minutes of deep sleep");
```

A part counts when it starts in the time you ask for. To get a whole night, start
before the user went to bed.

Two apps may both have written the same night. Choose one `source`.

`addSleep` adds a night, and needs the permission to write `sleep`:

```ts
const hour = 3_600_000;
const bedtime = Date.now() - 8 * hour;
await Health.addSleep([
  { kind: "in-bed", start: bedtime, end: bedtime + 8 * hour },
  { kind: "light", start: bedtime + hour, end: bedtime + 4 * hour },
  { kind: "deep", start: bedtime + 4 * hour, end: bedtime + 7 * hour },
]);
```

Only `in-bed` may overlap the other parts. iOS keeps it whole, and Android keeps
the time that no other part covers.

## Workouts

```ts
await Health.requestPermission({
  read: ["workouts", "distance", "active-energy"],
  write: ["workouts", "distance", "active-energy"],
});
await Health.addWorkout({
  kind: "running",
  start: Date.now() - 1_800_000,
  end: Date.now(),
  distance: 5000,
  energy: 320,
});
const runs = await Health.workouts({ start: Date.now() - 30 * 86_400_000 });
```

The `distance` and `energy` of a workout need the permissions of `distance` and
`active-energy`. `addWorkout` returns an ID, and `Health.remove("workouts", [id])` removes
the workout together with them.

## Platform notes

- **While an iPhone is locked**, its health data is encrypted, and a read fails with
  `locked`.
- **Android lets an app read the last 30 days** before the user first allowed it.
  Older data, also what your app added, needs
  `android.permission.health.READ_HEALTH_DATA_HISTORY` in `android.permissions`.
- **In the background** Android needs
  `android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND` there. `requestPermission`
  asks for both when the app names them and the phone has them.
- **The user's data stays theirs.** Apple and Google forbid to use it for ads or to
  sell it, and check it in review.
- The [Sensors](/modules/sensors) module counts steps while the app runs, without
  this permission.
