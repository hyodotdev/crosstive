---
title: Location
description: Where the device is and the address there, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api location
---

```bash
npx crosstive add location
```

```ts
import { Location, LocationError } from "@crosstive/location";

/** Where the device is, or `null` when the user or the device does not tell. */
export async function whereAmI() {
  if ((await Location.requestPermission()) === "denied") return null;
  try {
    return await Location.current(); // { latitude, longitude, ... }
  } catch (error) {
    if (!(error instanceof LocationError)) throw error;
    return null; // location is off, or no position was found
  }
}
```

`requestPermission` returns `granted` or `denied`, and asks only the first time.
The answer is a text, so compare it: `if ("denied")` is true too.

`address(latitude, longitude)` looks up the address there, on iOS, Android, and
Apple TV.

## Setup

- **iOS** requires a text that tells the user why. Set it in `crosstive.json` and
  build the app again; the build stops until it is there:

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSLocationWhenInUseUsageDescription": "Show shops near you."
      }
    }
  }
  ```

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
