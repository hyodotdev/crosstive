---
title: Alarms
description: Alarms and timers that ring like the phone's own clock, also when the app is closed, the phone is locked, or its sound is off, with snooze and repeats. Implemented in Swift with AlarmKit and in Kotlin.
generated: api alarms
---

```bash
npx crosstive add alarms
```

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

It rings until the user stops it, over the lock screen and through a silent phone. The screen
that shows then comes from iOS, and on Android from the module, so there is nothing to draw.

For something the user may miss, use [Notifications](/modules/notifications). Alarms are for what
they must not.

## Setup

**1. iOS** shows a reason when it asks the user. Say it in `crosstive.json`:

```json
{
  "ios": {
    "infoPlist": {
      "NSAlarmKitUsageDescription": "Rings when it is time to get up."
    }
  }
}
```

The build adds an app extension that shows the time a timer has left, with the app's bundle ID and
`.alarms`. Xcode makes it at Apple by itself when it signs automatically. A team that signs by hand
creates the ID and a provisioning profile for the extension.

Alarms need iOS 26. On an older iPhone `Alarms.isAvailable()` is `false`, and the other members fail with
`unavailable`. Hide what needs an alarm there.

**2. Android** asks for notifications first, from Android 13 on. Then `requestPermission` opens the
settings screen for exact alarms, where the user decides. Without both, setting an alarm fails with
`permission-denied`. An app whose purpose is an alarm clock or a calendar needs no settings screen, so only the
question about notifications is left. Google Play checks that it is one:

```json
{
  "android": {
    "permissions": ["android.permission.USE_EXACT_ALARM"]
  }
}
```

Call `requestPermission` while the app is on the screen. In the background Android can ask nobody, and it
fails with `busy`.

## The three kinds

| You want it to ring                       | Call                                                        |
| ----------------------------------------- | ----------------------------------------------------------- |
| At a time of the day, once or every week  | `setAlarm(alarm, { hour, minute, weekdays })`               |
| At one moment, such as before a departure | `setAlarmAt(alarm, at)`                                     |
| After a while                             | `setTimer(alarm, durationMs)`, which shows the time running |

A time of the day follows the phone: 6:30 stays 6:30 in another time zone. A moment stays the
same moment.

The `id` is yours. Setting an alarm with an `id` that exists replaces it, so an app that lets the user
change an alarm calls `setAlarm` again. When iOS refuses the new one, the old one is gone too, and
`onChanged` tells so.

## A timer

```tsx
import { useEffect, useState } from "react";
import { Button } from "react-native";

import { Alarms, type AlarmState } from "@crosstive/alarms";

export function TeaTimer() {
  const [state, setState] = useState<AlarmState | null>(null);

  useEffect(() => {
    const changed = Alarms.onChanged((change) => {
      if (change.id === "tea") setState(change.state);
    });
    return () => changed.remove();
  }, []);

  const steep = async () => {
    if ((await Alarms.requestPermission()) !== "granted") return;
    await Alarms.setTimer({ id: "tea", title: "Tea" }, 3 * 60_000);
  };

  if (!Alarms.isAvailable()) return null;
  if (state === "counting-down") {
    return <Button title="Pause" onPress={() => Alarms.pauseTimer("tea")} />;
  }
  if (state === "paused") {
    return <Button title="Go on" onPress={() => Alarms.resumeTimer("tea")} />;
  }
  if (state === "ringing") {
    return <Button title="Stop" onPress={() => Alarms.stop("tea")} />;
  }
  return <Button title="Steep for 3 minutes" onPress={steep} />;
}
```

`onChanged` also tells what the user did outside the app, such as a snooze. `state` is `null` when the
alarm is over. While the app is closed nobody tells it, so ask with `Alarms.all()` when it starts.

A timer and a snooze last as long as you said, also when the clock of the phone changes meanwhile. On iOS,
`ringsAt` is too early after the user paused a timer on the Lock Screen and went on while the app was
closed. It still rings at the right time.

## Your own sound, color, and words

```ts
import { Image } from "react-native";

import { Alarms } from "@crosstive/alarms";

export const wakeGently = (at: number) =>
  Alarms.setAlarmAt(
    {
      id: "gentle",
      title: "Good morning",
      soundUri: Image.resolveAssetSource(require("./birds.wav"))?.uri,
      color: "#0A7A4B",
      snoozeMinutes: 5,
      labels: { stop: "I am up", snooze: "5 more minutes" },
    },
    at,
  );
```

The sound is copied when you set the alarm, so it may be a file that the app deletes later. iOS
plays WAV, AIFF, and CAF files of up to 30 seconds, again and again; Android plays whatever it can
play elsewhere. `color` is always `#RRGGBB`.

`labels` are the words on the buttons, which are English unless set. iOS always shows its own word for
stopping.

## Good to know

- An alarm that nobody stops falls silent after 10 minutes on Android.
- After a restart of an Android phone the alarms come back once the user has unlocked it for the first
  time. One that should have rung while the phone was off does not ring late: it is over, or
  waits for its next weekday.
- "Force stop" in Android's settings clears the alarms of an app. They come back when the app next uses
  `Alarms`, so call `Alarms.all()` at every start.
- Android 14 shows the ringing screen over the lock screen only for apps that the user lets do so, which
  Google Play sets for alarm clocks. The others ring with a notification that has the same buttons.
- `pauseTimer` on the snooze of a weekly alarm also holds its later days on Android, until `resumeTimer`.
- Android takes 500 alarms of an app, scheduled notifications included. One more fails with `too-many`.
- A user who takes the permission back also stops the alarms. `Alarms.permission()` tells.
