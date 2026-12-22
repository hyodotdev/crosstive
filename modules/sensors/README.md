# @crosstive/sensors

The accelerometer, gyroscope, compass, attitude, barometer, step
counter, and Android's light sensor, with the same axes, signs, and units
everywhere, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web (part of it).

```ts
import { Sensors } from "@crosstive/sensors";

Sensors.setInterval("accelerometer", 50); // milliseconds; 100 unless set
const subscription = Sensors.onAccelerationChanged(({ x, y, z }) => {
  // In units of gravity: flat on a table, z is -1.
});
subscription.remove(); // the sensor stops with its last listener
```

`x` points to the right of the screen, `y` to its top, and `z` out of it. The
step counter asks the user first, with `requestPermission("step-counter")`; so
does the barometer on iOS, and every sensor in Safari.

## Install

```bash
npx crosstive add sensors
npm install
```

For the step counter or the barometer, iOS needs `NSMotionUsageDescription`
under `ios.infoPlist` in `crosstive.json`. Then build the app again:
`npm run ios` or `npm run android`. An app whose native projects you maintain
by hand runs `pod install` and `npx crosstive doctor`, which names what to add.

Behavior and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/sensors). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/sensors/generated/reference.md),
which is generated from the module's Rust spec.
