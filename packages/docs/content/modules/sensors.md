---
title: Sensors
description: The accelerometer, gyroscope, compass, attitude, barometer, step counter, and Android's light sensor, with the same axes, signs, and units everywhere. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api sensors
---

```bash
npx crosstive add sensors
```

```ts
import { Sensors } from "@crosstive/sensors";

const subscription = Sensors.onAccelerationChanged(({ x, y, z }) => {
  // In units of gravity: flat on a table, z is -1.
});
// When the screen goes away:
subscription.remove();
```

## Setup

- **iOS** requires `NSMotionUsageDescription`, also in an app that reads only the
  accelerometer: the build stops without it. iOS shows the text when the app asks
  for the step counter or the barometer. Add it in `crosstive.json` and build
  the app again.

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSMotionUsageDescription": "Your steps fill the ring on the home screen."
      }
    }
  }
  ```

- **Android** needs nothing from you: the build adds the permission
  `android.permission.ACTIVITY_RECOGNITION` for the step counter. In an app you maintain by hand,
  `npx crosstive doctor` names it. An app that does not count steps can
  [remove it](/getting-started/native-code) with `tools:node="remove"`; the
  other sensors work without it.
- **The web** gives readings only to `https://` pages and `localhost`.

## The sensors

| Sensor                | Event                         | Reports                                                                                    | Web |
| --------------------- | ----------------------------- | ------------------------------------------------------------------------------------------ | --- |
| `accelerometer`       | `onAccelerationChanged`       | Acceleration with gravity, in units of gravity                                             | Yes |
| `linear-acceleration` | `onLinearAccelerationChanged` | Acceleration without gravity, in units of gravity                                          | Yes |
| `gyroscope`           | `onRotationChanged`           | Speed of rotation, in radians per second                                                   | Yes |
| `magnetometer`        | `onMagneticFieldChanged`      | Magnetic field, in microtesla                                                              | No  |
| `attitude`            | `onAttitudeChanged`           | How the device is held: `pitch`, `roll`, `yaw`, in radians                                 | Yes |
| `barometer`           | `onPressureChanged`           | Air pressure in hectopascals, and the change of altitude in meters since the event started | No  |
| `step-counter`        | `onStepped`                   | Steps since the event started                                                              | No  |
| `light`               | `onLightChangedAndroid`       | Light on the screen, in lux. Android only                                                  | No  |
| `proximity`           | `onProximityChanged`          | Whether something is close to the front of the phone                                       | No  |

A sensor runs while its event has a listener and stops with the last one, so
remove the listener when the screen goes away. `at` in a reading is when it was
measured, in milliseconds since 1970.

`Sensors.isAvailable(sensor)` says whether the device has a sensor. A listener
of a sensor that is missing is never called. A computer's browser has the
events and no sensor, so there `isAvailable` is `true` and no reading arrives.

## Axes and signs

Hold the device upright with the screen toward you: `x` points right, `y` up,
and `z` out of the screen at you. The axes belong to the device and do not turn
when the screen does. The module converts what Android and the browsers report,
so the same position gives the same numbers:

| The device                   | `x` | `y`  | `z`  | `pitch` | `roll` |
| ---------------------------- | --- | ---- | ---- | ------- | ------ |
| Flat on a table, screen up   | `0` | `0`  | `-1` | `0`     | `0`    |
| Upright                      | `0` | `-1` | `0`  | `π/2`   | `0`    |
| Lying on its right edge      | `1` | `0`  | `0`  | `0`     | `π/2`  |
| Flat on a table, screen down | `0` | `0`  | `1`  | `0`     | `±π`   |

Rotation is positive counterclockwise when you look at the device from the end
of the axis: turning a phone on a table to the left gives a positive `z`.

`pitch` is between `-π/2` and `π/2`; `roll` and `yaw` are between `-π` and `π`.
`yaw` is measured from a direction the platform picks when the sensor starts,
not from north, so compare two of its values. Near upright, `roll` and `yaw` turn
around the same line and can jump; use the acceleration there.

`onLinearAccelerationChanged` is `onAccelerationChanged` without the pull of
gravity, so a device that lies still reads about `0` on every axis. With the same
signs, a push reads opposite to its direction: a device pushed to its right
starts with a negative `x`.

## A bubble level

```tsx
import { Sensors } from "@crosstive/sensors";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

export function Level() {
  const [tilt, setTilt] = useState<{ x: number; y: number } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    Sensors.isAvailable("accelerometer").then(
      (has) => setMissing(!has),
      () => setMissing(true), // Apple TV has no sensors.
    );
    Sensors.setInterval("accelerometer", 33); // about 30 a second
    const subscription = Sensors.onAccelerationChanged(({ x, y }) =>
      setTilt({ x, y }),
    );
    return () => subscription.remove();
  }, []);

  if (missing) return <Text>This device has no accelerometer.</Text>;
  if (tilt === null) return <Text>Waiting for the sensor…</Text>;
  const level = Math.hypot(tilt.x, tilt.y) < 0.02;
  return (
    <View style={styles.dish}>
      {/* The bubble goes to the higher side. */}
      <View
        style={[
          styles.bubble,
          level && styles.level,
          {
            transform: [
              { translateX: -tilt.x * 100 },
              { translateY: tilt.y * 100 },
            ],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  dish: {
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: "#eee",
    alignItems: "center",
    justifyContent: "center",
  },
  bubble: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#E5484D",
  },
  level: { backgroundColor: "#30A46C" },
});
```

In Safari on iPhone, call `requestPermission` from a tap first, as below.

## A shake

```tsx
import { Sensors } from "@crosstive/sensors";
import { useEffect } from "react";

export function useShake(onShake: () => void) {
  useEffect(() => {
    let last = 0;
    Sensors.setInterval("linear-acceleration", 50);
    const subscription = Sensors.onLinearAccelerationChanged(
      ({ x, y, z, at }) => {
        // One shake is many readings, so the next counts after a second.
        if (Math.hypot(x, y, z) < 1.5 || at - last < 1000) return;
        last = at;
        onShake();
      },
    );
    return () => subscription.remove();
  }, [onShake]);
}
```

Lower `1.5` to react to a gentler shake.

## How often

```ts
Sensors.setInterval("gyroscope", 20); // 50 times a second
```

The interval is `100` milliseconds unless set, and at least `10`. It belongs to
the sensor, applies at once to every listener of its event, and goes back to
`100` when the JavaScript reloads. The system may send readings more slowly. A
barometer reads about once a second on iOS. When JavaScript is busy, readings
in between are dropped and the newest one arrives.

## The light in the room

Android tells how much light falls on the screen, so a reader can choose a dark
page at night. iOS keeps its light sensor to itself: there, and everywhere, the
user's own setting is in React Native's `useColorScheme`.

```tsx
import { Sensors } from "@crosstive/sensors";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

/** Whether the room is dark. Always `false` where the system does not tell. */
export function useDarkRoom() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = Sensors.onLightChangedAndroid(({ lux }) =>
      setDark(lux < 10),
    );
    return () => subscription.remove();
  }, []);
  return dark;
}
```

About `1` lux is a full moon, `300` an office, and more than `10000` daylight.
Many sensors report only when the light changes.

## Held to the ear

A phone knows whether something is a few centimeters from its front, so a voice
message can move from the speaker to the earpiece when the user lifts it to the
ear. The first event tells how it is now.

```tsx
import { Sensors } from "@crosstive/sensors";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

/** Whether the phone is at the ear. Listen only while something plays. */
export function useAtEar(isPlaying: boolean) {
  const [atEar, setAtEar] = useState(false);
  useEffect(() => {
    if (!isPlaying || Platform.OS === "web") return;
    const subscription = Sensors.onProximityChanged(({ near }) =>
      setAtEar(near),
    );
    return () => {
      subscription.remove();
      setAtEar(false);
    };
  }, [isPlaying]);
  return atEar;
}
```

iOS turns the screen off while something is near and anyone listens. Android leaves it
on. An iPad and most tablets have no such sensor: `isAvailable("proximity")` is `false`
there, and no event comes.

## Permission

| Sensor                                                          | iOS app          | Android app                        | Safari on iPhone and iPad | Other browsers |
| --------------------------------------------------------------- | ---------------- | ---------------------------------- | ------------------------- | -------------- |
| `accelerometer`, `linear-acceleration`, `gyroscope`, `attitude` | No question      | No question                        | Asks, from a tap          | No question    |
| `magnetometer`                                                  | No question      | No question                        | -                         | -              |
| `barometer`                                                     | Motion & Fitness | No question                        | -                         | -              |
| `step-counter`                                                  | Motion & Fitness | Physical activity, from Android 10 | -                         | -              |
| `light`                                                         | -                | No question                        | -                         | -              |
| `proximity`                                                     | No question      | No question                        | -                         | -              |

`requestPermission(sensor)` returns the access, and asks when the user can still
answer. The answer is a text, so compare it: `if ("denied")` is true too. A call
made while the question is open waits for that answer. `permission(sensor)` never asks:

```ts
const allowed = (await Sensors.permission("step-counter")) === "granted";
```

| Access      | Meaning                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `granted`   | The app may read the sensor, also where there is no question                                                                                  |
| `denied`    | The user refused. Android asks once more when you call `requestPermission`; after that only the settings (`Linking.openSettings()`) change it |
| `not-asked` | The app has not asked, or the user closed Android's question without an answer                                                                |

Safari does not tell its answer: `permission` is `not-asked` until the page has
called `requestPermission`. Chrome does not ask, and is `denied` only when the
user turned motion sensors off in its settings.

## A step counter

```tsx
import { Sensors, SensorsError } from "@crosstive/sensors";
import { useEffect, useState } from "react";
import { Button, Linking, Platform, Text } from "react-native";

export function StepCounter() {
  const [steps, setSteps] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);

  // Starts to count once the user allows it.
  useEffect(() => {
    const subscription = Sensors.onStepped(({ count }) => setSteps(count));
    return () => subscription.remove();
  }, []);

  const allow = async () => {
    try {
      const access = await Sensors.requestPermission("step-counter");
      setProblem(
        access === "granted" ? null : "Allow motion data in the settings.",
      );
    } catch (error) {
      if (!(error instanceof SensorsError)) throw error;
      setProblem(
        error.code === "unavailable"
          ? "This device does not count steps."
          : error.message,
      );
    }
  };

  return (
    <>
      <Text>{steps} steps</Text>
      <Button title="Count my steps" onPress={allow} />
      {problem !== null && (
        <>
          <Text>{problem}</Text>
          {Platform.OS !== "web" && (
            <Button title="Settings" onPress={() => Linking.openSettings()} />
          )}
        </>
      )}
    </>
  );
}
```

`onStepped` starts at zero for each start of the event and reports when the
count grows, a few seconds after the steps. It does not ask by itself: without
permission it waits, and starts when the user allows it in the question or in the
settings.

### Steps in the past

iOS keeps the steps of the last seven days, also from when the app was closed:

```ts
import { Sensors } from "@crosstive/sensors";
import { Platform } from "react-native";

if (
  Platform.OS === "ios" &&
  !Platform.isTV &&
  (await Sensors.isAvailable("step-counter")) &&
  (await Sensors.requestPermission("step-counter")) === "granted"
) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const today = await Sensors.stepsBetweenIOS(midnight, Date.now());
}
```

It rejects with `permission-denied` until the user has allowed the step
counter. Android keeps no history an app can read without Health Connect.

## Errors

| Code                | When                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `unavailable`       | The device or the browser does not have the sensor                                                           |
| `permission-denied` | `stepsBetweenIOS` without permission                                                                         |
| `busy`              | `requestPermission` while the app is not on screen                                                           |
| `invalid-input`     | An interval below 10 ms, or an end before its start                                                          |
| `failed`            | The system or the browser reported a failure, such as Safari when no tap led to the call; `message` holds it |

## Platform notes

- **Apple TV** has no sensors: every call rejects with `unavailable`, and no
  event fires.
- **In the background** no motion arrives: iOS suspends the app, Android stops
  sending from Android 9, and a browser stops for a hidden page. The step
  counter goes on counting, and the next event after the app returns holds the
  steps in between.
- **iOS** takes rotation, magnetic field, and attitude from Core Motion's device
  motion, which removes the sensors' own error. The first magnetic field can
  take a few seconds, and may need the user to move the device in a figure
  eight.
- **iOS shows the Motion & Fitness question** by itself when `onPressureChanged`
  gets its first listener. Call `requestPermission("barometer")` before to
  choose the moment.
- **Android** removes the sensors' own error too. `attitude` works without the
  compass where the device has a gyroscope, so a magnet does not disturb it.
  Android 12 limits apps to 200 readings a second; the module's 100 stay below.
- **Altitude on Android** is computed from the pressure of the standard
  atmosphere. Weather moves it by several meters in a few hours, on both
  platforms.
- **Simulators** have no sensors. The Android emulator has them under Extended
  controls › Virtual sensors.

## Coming from `expo-sensors`

- One module with one event per sensor, in place of a class for each. There is
  no `isAvailableAsync` per class: use `isAvailable(sensor)`. `permission(sensor)`
  and `requestPermission(sensor)` replace `getPermissionsAsync` and
  `requestPermissionsAsync`.
- `setInterval` is per sensor and starts at 100 ms.
- `onAccelerationChanged` has the sign and unit of `Accelerometer`: units of
  gravity, `z = -1` on a table.
- `onLinearAccelerationChanged` replaces `DeviceMotion.acceleration`, in units of
  gravity in place of m/s², with [the same signs](#axes-and-signs) on every
  platform.
- `onRotationChanged` is in radians per second.
- `onAttitudeChanged` replaces `DeviceMotion.rotation`, with `pitch` and `roll`
  in place of `beta` and `gamma`.
- `onMagneticFieldChanged` is the calibrated field. The uncalibrated one is not
  offered.
- `onLightChangedAndroid` replaces `LightSensor`, with `lux` in place of
  `illuminance`.
- `stepsBetweenIOS` replaces `Pedometer.getStepCountAsync`.
