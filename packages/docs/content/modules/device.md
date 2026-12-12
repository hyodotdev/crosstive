---
title: Device
description: Device model, system version, battery state, and biometric confirmation, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api device
---

```bash
npx crosstive add device
```

```ts
import { Device } from "@crosstive/device";

const model = Device.model(); // "Pixel 8"
const { name, version } = Device.system();
const { level, charging } = Device.battery(); // level: 0 to 1, or null
```

## Setup

`Device.authenticate` shows the system biometric prompt.

- **iOS** requires `NSFaceIDUsageDescription`, in every app that installs the
  module, also one that never calls `Device.authenticate`: the build and
  `doctor` stop until it is set. Add its text under `ios.infoPlist` in
  `crosstive.json` and build the app again, or add the key to `Info.plist`
  yourself in an app you maintain by hand. Without it iOS stops the app when
  the prompt opens.
- **Android** needs nothing from you: the module declares its permission.

## Confirming the user

```ts
import { Platform } from "react-native";
import { Device, DeviceError } from "@crosstive/device";

// Browsers and Apple TV have no biometric prompt.
if (Platform.OS === "web" || Platform.isTV) return;
try {
  const confirmed = await Device.authenticate("Confirm it is you");
  if (!confirmed) return; // the user did not confirm
} catch (error) {
  if (
    error instanceof DeviceError &&
    (error.code === "biometrics-unavailable" ||
      error.code === "biometrics-not-enrolled")
  ) {
    // Offer another way to sign in.
  }
}
```

`false` means the user did not confirm: they cancelled, or on iOS their face
or finger did not match. On Android the prompt stays open after a try that
does not match, and too many of them reject with `authentication-failed`. The
prompt offers biometrics only, never the device passcode. On
Apple TV and the web the call rejects with `unavailable`.

## Watching the battery

```ts
const subscription = Device.onBatteryChanged((state) => {
  console.log(state.level, state.charging);
});

subscription.remove();
```

## Platform-only members

`Device.idfvIOS` and `Device.sdkIntAndroid` each exist on one platform. On the
others they return `null`:

```ts
const apiLevel = Device.sdkIntAndroid(); // 34, or null outside Android
```

## Platform notes

- **`charging` means connected to power**, including a full battery.
- **The iOS simulator reports no battery:** `level` is `null` and
  `Device.onBatteryChanged` never fires there.
- **Android below 9 has no system biometric prompt**, so
  `Device.authenticate` rejects with `biometrics-unavailable`.
- **On Android the app must be in the foreground** for the prompt to show.
- **An Apple TV has no battery:** `level` is `null`, `charging` is `true`, and
  `Device.onBatteryChanged` never fires.
- **On the web** `Device.model` is what the browser tells, often only `iPhone` or
  `Macintosh`, and `Device.isSimulator` is always `false`. `Device.system` returns `Web` and the browser's user agent.
  Only Chromium browsers report the battery; in others `level` is `null` and
  `Device.onBatteryChanged` never fires.
