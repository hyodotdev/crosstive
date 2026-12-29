---
title: Location
description: Where the device is, how it moves, and the address there. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api location
---

```bash
npx crosstive add location
```

```ts
import { Location, LocationError } from "@crosstive/location";

/** Where the device is, or `null` when the user or the device does not tell. */
export async function whereAmI() {
  if ((await Location.requestPermission()) !== "granted") return null;
  try {
    return await Location.current(); // { latitude, longitude, accuracy, … }
  } catch (error) {
    if (!(error instanceof LocationError)) throw error;
    return null; // location is off, or no position was found
  }
}
```

The app reads the location while it is on screen.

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

- **Android** needs nothing from you: the module declares the permissions.
- **The web** asks in the browser, which allows it only on `https://` pages and
  `localhost`.

## Ask the user

`requestPermission` returns `granted` or `denied`, and asks only the first time.
`permission` tells without asking, and can also be `not-asked`.

An app that needs the exact position, such as a map with directions, says so on
Android:

```ts
import { Location } from "@crosstive/location";

export async function mayNavigate(): Promise<boolean> {
  const access = await Location.requestPermission({ precise: true });
  return access === "granted" && (await Location.isPrecise());
}
```

The user can still choose the approximate position, which is right within a few
kilometers. `isPrecise` tells which one the app gets. Browsers do not say, so
there it is `true` with every permission.

## Follow the device

`watch` starts it, `onMoved` reports each position, and `unwatch` ends it:

```tsx
import { useEffect, useState } from "react";
import { Platform, Text } from "react-native";
import { Location, LocationError } from "@crosstive/location";

export function Speed() {
  const [text, setText] = useState("Finding you…");

  useEffect(() => {
    if (Platform.isTV) return; // A TV stays where it is.
    let left = false;
    const moved = Location.onMoved(({ speed }) =>
      setText(
        speed === null ? "Not moving" : `${Math.round(speed * 3.6)} km/h`,
      ),
    );
    const lost = Location.onLost(({ message }) => setText(message));
    const start = async () => {
      await Location.requestPermission({ precise: true });
      if (left) return; // The user left the screen before they answered.
      await Location.watch({ accuracy: "high", distance: 5 });
    };
    start().catch((error) => {
      if (!(error instanceof LocationError)) throw error;
      setText(error.message);
    });
    return () => {
      left = true;
      moved.remove();
      lost.remove();
      Location.unwatch();
    };
  }, []);

  return <Text>{text}</Text>;
}
```

`onLost` reports that `watch` ended by itself, because the user turned location
off or took the permission back. Call `watch` again once it is allowed. Browsers
report only the permission.

Reports pause while the app is in the background. An app has one `watch`: a
second call replaces the options of the first.

## How exact

`current` and `watch` take an `accuracy`. A more exact position takes longer and
more battery:

| Accuracy   | About              | For                           |
| ---------- | ------------------ | ----------------------------- |
| `low`      | A kilometer        | Weather, news                 |
| `balanced` | A hundred meters   | Shops nearby. Used unless set |
| `high`     | As good as it gets | Directions, tracking a run    |

`lastKnown` returns at once with the last position the system found, or `null`. A
browser has only the one that this page got.
Its `at` tells how old it is. Show it while `current` looks for a new one.

## Compass

`onTurned` reports where the top of the device points, on iOS and Android, while
someone listens:

```ts
import { Platform } from "react-native";
import { Location } from "@crosstive/location";

/** Calls `show` with degrees clockwise from north. */
export function compass(show: (degrees: number) => void) {
  if (Platform.OS === "web") return { remove() {} };
  return Location.onTurned(({ geographic, magnetic }) =>
    show(geographic ?? magnetic),
  );
}
```

`geographic` counts from the North Pole, as maps do. It is `null` until the
system knows where the device is, since the magnetic pole is elsewhere.

The top is the edge that is up in portrait, also when the screen turns to
landscape.

## Addresses

On iOS, Android, and Apple TV, `address` looks up what is at a position, and
`find` the positions of an address or a place name:

```ts
import { Platform } from "react-native";
import { Location } from "@crosstive/location";

export async function cityOf(place: string): Promise<string | null> {
  if (Platform.OS === "web") return null;
  const [best] = await Location.find(place);
  if (!best) return null;
  const address = await Location.address(best.latitude, best.longitude);
  return address?.city ?? null;
}
```

Look up what the user asks for, one at a time: Apple and Google refuse apps that
ask too often.

## Errors

| Code                | When                                                                       | Then                                      |
| ------------------- | -------------------------------------------------------------------------- | ----------------------------------------- |
| `permission-denied` | The user did not allow the location                                        | Explain why, and link to the settings     |
| `unavailable`       | Location is off, the device found no position, or it has no address lookup | Check `isTurnedOn` to tell which          |
| `network`           | `address`, `find`, or on iOS `current` could not reach the network         | Try again later                           |
| `failed`            | Anything else; `message` holds what the system said                        | Show it, and let the user type an address |

## Platform notes

- **Android without Google Play services** often has no address lookup, which
  then fails with `unavailable`.
- **Browsers** ask only together with a position, so there `requestPermission`
  finds one. They have no address lookup and no compass.
- **Apple TV** finds its position once, with `current`; it does not move.
- **Parts of an address differ** by country and platform. Show what is there.
