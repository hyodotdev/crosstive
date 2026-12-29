# @crosstive/background-location

Follows the device while your app is in the background, and tells when it enters
or leaves an area. Implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { BackgroundLocation } from "@crosstive/background-location";

export async function startRun(): Promise<boolean> {
  const access = await BackgroundLocation.requestPermission();
  if (access === "denied") return false;
  await BackgroundLocation.start({
    notificationAndroid: { title: "Your run is being recorded" },
    accuracy: "high",
  });
  return true;
}
```

An app that needs the location only on its screen uses
[`@crosstive/location`](https://crosstive.hyo.dev/modules/location), which asks
the user for less.

## Install

```bash
npx crosstive add background-location
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Areas, what the stores ask of such an app, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/background-location). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/background-location/generated/reference.md),
which is generated from the module's Rust spec.
