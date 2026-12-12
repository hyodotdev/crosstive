# @crosstive/device

Device model, system version, battery state, and biometric confirmation for
React Native, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV (part of it), Web (part of it).

```ts
import { Platform } from "react-native";
import { Device, DeviceError } from "@crosstive/device";

Device.model(); // 'iPhone18,1' or 'Pixel 8'
Device.system(); // {name: 'Android', version: '14'}
Device.battery(); // {level: 0.82, charging: true}

const subscription = Device.onBatteryChanged((battery) => {
  console.log(battery.level);
});
subscription.remove();

// Browsers and Apple TV have no biometric prompt.
if (Platform.OS === "web" || Platform.isTV) return;
try {
  const confirmed = await Device.authenticate("Confirm the payment");
} catch (error) {
  if (error instanceof DeviceError) {
    console.log(error.code); // 'biometrics-not-enrolled', ...
  }
}
```

## Install

```bash
npx crosstive add device
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/device). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/device/generated/reference.md),
which is generated from the module's Rust spec.
