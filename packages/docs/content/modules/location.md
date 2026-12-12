---
title: Location
description: Where the device is and the address there, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api location
---

```bash
npx crosstive add location
```

```ts
import { Platform } from "react-native";
import { Location } from "@crosstive/location";

if (await Location.requestPermission()) {
  const { latitude, longitude } = await Location.current();
  if (Platform.OS !== "web") {
    const address = await Location.address(latitude, longitude);
  }
}
```

## Setup

- **iOS** requires `NSLocationWhenInUseUsageDescription`. Add its text under
  `ios.infoPlist` in `crosstive.json` and build the app again.
- **Android** needs nothing from you: the module declares the permission for the
  approximate location.
- **The web** asks in the browser, which allows it only on `https://` pages and
  `localhost`.

## When there is no position

`current` fails with `permission-denied` when the user did not allow it, and
with `unavailable` when location is off or the device finds no position. Check
`servicesEnabled` first to tell the user which one it is. `address` fails with
`network` when the lookup could not reach it, and returns `null` when the
system knows no address.

## Platform notes

- **Android asks for the approximate location** only, so the position is within
  about two kilometers.
- **The address lookup on Android** comes with Google Play services; a device
  without them fails with `failed`.
- **Browsers have no address lookup**, so on the web `address` rejects with
  `unavailable`. `requestPermission` finds the position once there, because a
  browser asks only for that.
- **Parts of an address differ** by country and platform. Show what is there.
