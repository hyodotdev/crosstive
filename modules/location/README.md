# @crosstive/location

Where the device is and the address there, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV (part of it), Web (part of it).

```ts
import { Platform } from "react-native";
import { Location } from "@crosstive/location";

if ((await Location.requestPermission()) === "granted") {
  const { latitude, longitude } = await Location.current();
  if (Platform.OS !== "web") {
    const address = await Location.address(latitude, longitude);
  }
}
```

## Install

```bash
npx crosstive add location
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/location). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/location/generated/reference.md),
which is generated from the module's Rust spec.
