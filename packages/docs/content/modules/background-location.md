---
title: BackgroundLocation
description: Follows the device while the app is in the background, and tells when it enters or leaves an area. Implemented in Swift and Kotlin.
generated: api background-location
---

```bash
npx crosstive add background-location
```

Say what to do with the positions, in a file `index.js` imports:

```ts title="background.ts"
import { BackgroundLocation } from "@crosstive/background-location";

BackgroundLocation.onMoved((positions) => {
  fetch("https://example.com/run", {
    method: "POST",
    body: JSON.stringify(positions),
  }).catch(() => {}); // offline: keep them, and send them later
});
```

```js title="index.js"
import "./background";
```

Then start it from a button:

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

export const endRun = () => BackgroundLocation.stop();
```

It goes on while the user locks the phone or opens another app, until `stop`.
An app that needs the location only on its screen uses
[Location](/modules/location), which asks the user for less.

## Setup

- **iOS** requires two texts that tell the user why. Set them in
  `crosstive.json` and build the app again; the build adds the `location`
  background mode:

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSLocationWhenInUseUsageDescription": "Record your run.",
        "NSLocationAlwaysAndWhenInUseUsageDescription": "Remind you when you reach a place on your list."
      }
    }
  }
  ```

- **Android** needs nothing from you: the module declares the permissions and
  its service.

Both stores look closely at such an app. Apple asks what the background location
is for in the review, and Google Play has a form for the background permission
and one for the service, each with a short video. Explain the reason to the user
on a screen of your own before `requestPermission`.

An app whose native projects you maintain by hand copies `AppDelegate.swift` and
`SceneDelegate.swift` from a new app: iOS starts JavaScript without a screen only
when the app does.

## The two permissions

| Access         | What works                                                                |
| -------------- | ------------------------------------------------------------------------- |
| `while-in-use` | `start` on a screen of the app. It goes on in the background until `stop` |
| `always`       | That, and `setAreas`. On Android it also needs the exact location         |
| `denied`       | Nothing. Only the user can change it, in the settings                     |
| `not-asked`    | Nothing yet                                                               |

`requestPermission` asks for the first and then for the second. Android 11 and
later opens the settings for the second one. iOS asks for it once, and the user
can also decide on it days later, when iOS shows where your app was.

On Android the user can allow only the approximate location. `permission()` can then
be `always` while `setAreas` rejects with `permission-denied`.

## Watch areas

`setAreas` tells the system which circles matter. It watches them without your
app, also after the app was closed or the device restarted, and starts the app
when the device crosses an edge:

```ts title="background.ts"
import { BackgroundLocation } from "@crosstive/background-location";

BackgroundLocation.onCrossed(({ id, entered }) => {
  if (id === "office" && entered) console.log("At work");
});
```

```ts
import { BackgroundLocation } from "@crosstive/background-location";

export async function watchOffice(): Promise<void> {
  if ((await BackgroundLocation.requestPermission()) !== "always") return;
  await BackgroundLocation.setAreas([
    { id: "office", latitude: 37.5663, longitude: 126.9779, radius: 150 },
  ]);
}
```

- Each call replaces the areas before it. `setAreas([])` ends it, and `areas()`
  returns what is watched.
- When the device is inside an area at the start, `onCrossed` reports it as
  entered. Android does so again after the device restarted, after an update of the
  app, or after the user stopped the app in the settings and opened it again.
- iOS watches up to 20 areas and Android up to 100. Watch the nearest ones when
  you have more.
- Expect some minutes and about a hundred meters of delay. A radius under `100`
  is often missed. An Android device without Google Play services, or with
  Google's location accuracy turned off, takes up to half an hour while the app is
  closed.

To show a notification for it, call
[`Notifications.show`](/modules/notifications) in `onCrossed`.

## In the background

- **Android** shows your `notificationAndroid` while `start` goes on. From Android
  13 on, the notification appears in the list only when the user allowed
  notifications; the tracking works either way.
- **iOS** shows its own mark in the status bar.
- **A closed app on iOS:** after iOS ended the app to free memory, it starts it
  again when the device has moved some hundred meters, and `start` goes on. That
  needs `always`: with `while-in-use` nothing is reported until the user opens the
  app. When the user closes the app in the app switcher, iOS does not start it
  again for `start`.
- **A closed app on Android:** `start` goes on, also after the user closed the
  app. It ends when the device restarts, when the user stops the app or takes the
  permission back in the settings, or when Android cannot start it again.
- `isTracking()` tells whether `start` goes on. It is `false` once the user took the
  permission back. Ask it when the app opens, to show
  the right button or to call `start` again.

## Save battery

Take the lowest `accuracy` that works: `low` is about a kilometer, `balanced` a
hundred meters and used unless set, and `high` as exact as the device can.
`distance` is how many meters the device moves before the next report, `10`
unless set. Areas cost the least, since the system watches them for every app
together.

## Errors

| Code                | When                                                | Then                                  |
| ------------------- | --------------------------------------------------- | ------------------------------------- |
| `permission-denied` | The user did not allow what the call needs          | Explain why, and link to the settings |
| `busy`              | `start` was called while the app is not on screen   | Start it from a button                |
| `unavailable`       | Location is off                                     | Ask the user to turn it on            |
| `invalid-input`     | An area is wrong, or there are too many             | Read `message`, which names it        |
| `failed`            | Anything else; `message` holds what the system said | Show it                               |
