---
title: Bluetooth
description: Finds Bluetooth Low Energy devices, connects to them, and reads, writes, and watches their values. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api bluetooth
---

```bash
npx crosstive add bluetooth
```

```ts
import { Platform } from "react-native";
import { Bluetooth } from "@crosstive/bluetooth";

/** Follows the first heart rate sensor nearby. Returns a function that ends it. */
export async function followHeartRate(show: (beats: number) => void) {
  if (Platform.OS === "web") return; // see "In a browser"
  if ((await Bluetooth.requestPermission()) !== "granted") return;

  await Bluetooth.startScan({ services: ["180d"] });
  let sensor: string | undefined;
  const found = Bluetooth.onFound(async ({ id: device }) => {
    if (sensor) return;
    sensor = device;
    try {
      await Bluetooth.stopScan();
      await Bluetooth.connect(device);
      await Bluetooth.watch({ device, service: "180d", value: "2a37" });
    } catch (error) {
      console.warn(error);
    }
  });
  const changed = Bluetooth.onValueChanged(({ data }) => {
    const view = new DataView(data);
    // The first bit tells whether the number takes one byte or two.
    show(view.getUint8(0) & 1 ? view.getUint16(1, true) : view.getUint8(1));
  });

  return async () => {
    found.remove();
    changed.remove();
    await Bluetooth.stopScan();
    if (sensor) await Bluetooth.disconnect(sensor);
  };
}
```

The module is for Bluetooth Low Energy, which sensors, locks, lights, and watches
use. Headphones and speakers use another kind of Bluetooth, which
the system connects itself.

## Setup

- **iOS and Apple TV** need a text that tells the user why the app uses
  Bluetooth. Set it in `crosstive.json` and build the app again:

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSBluetoothAlwaysUsageDescription": "Your heart rate comes from your chest strap."
      }
    }
  }
  ```

- **Android** needs nothing from you: the build adds the permissions. The user is
  asked about devices nearby; on Android 11 and older, about the location, which
  must also be on for a search there.
- **The web** needs a page on `https://` or `localhost`.

## Before anything else

`state` tells whether Bluetooth can be used, and never asks:

| `state()`     | Meaning                                                      |
| ------------- | ------------------------------------------------------------ |
| `on`          | Ready                                                        |
| `off`         | The user turned it off. Ask them to turn it on               |
| `not-asked`   | Call `requestPermission`                                     |
| `denied`      | The user said no. Only the settings change that              |
| `unavailable` | The device or browser has none, such as the simulator of iOS |

`onStateChanged` tells when the user turns Bluetooth on or off later:

```ts
const subscription = Bluetooth.onStateChanged((state) => {
  if (state === "off") console.log("Turn on Bluetooth to go on.");
});
// When the screen closes: subscription.remove();
```

`requestPermission` returns `granted` or `denied`. When Bluetooth is not ready,
`startScan` and `connect` fail with `permission-denied` or `off`, or with
`unavailable` on a device that has none. A call to a device that is not connected
fails with `not-connected`.

## Find devices

`startScan` looks for devices until `stopScan`. Name the services you need: the
list is shorter, the battery lasts longer, and iOS requires it in the
background.

```ts
import { useEffect, useState } from "react";
import { FlatList, Platform, Text } from "react-native";
import { Bluetooth, type FoundDevice } from "@crosstive/bluetooth";

export function Nearby() {
  const [devices, setDevices] = useState<FoundDevice[]>([]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    let left = false;
    const found = Bluetooth.onFound((device) =>
      setDevices((all) => [
        ...all.filter(({ id }) => id !== device.id),
        device,
      ]),
    );
    Bluetooth.requestPermission()
      .then((access) =>
        access === "granted" && !left ? Bluetooth.startScan() : undefined,
      )
      .catch(console.warn);
    return () => {
      left = true;
      found.remove();
      Bluetooth.stopScan();
    };
  }, []);

  return (
    <FlatList
      data={devices}
      keyExtractor={({ id }) => id}
      renderItem={({ item }) => (
        <Text>
          {item.name ?? "No name"}, {item.signal} dBm
        </Text>
      )}
    />
  );
}
```

A device is told again when it announces something new, and otherwise at most once
a second, with its current `signal`: about `-40` beside the phone and `-90` at the
edge of its reach. `manufacturerData` holds what its maker put into the announcement.

The module does not find beacons that tell a place: iOS leaves the data of an iBeacon
out, and Android 12 and newer may leave out the whole beacon, because the app declares
that it does not look for the user's place.

Keep the `id` to connect again later without a search. It belongs to this phone:
another phone knows the same device by another one.

## Connect

`connect` resolves with everything the device offers. While the device does not
answer, it keeps trying, and gives up after 15 seconds with `timed-out`;
`timeoutMs` changes that, and `Infinity` tries until `disconnect`.

```ts
const services = await Bluetooth.connect(device, { timeoutMs: 5000 });
for (const { id, values } of services) {
  console.log(id, values); // "180f" [{ id: "2a19", readable: true, ... }]
}
```

`onDisconnected` tells when the connection ends by itself, such as when the user
walks away. The device does not come back by itself; `connect` again:

```ts
const lost = Bluetooth.onDisconnected(({ device }) => {
  Bluetooth.connect(device, { timeoutMs: 60_000 }).catch(console.warn);
});
```

`disconnect` ends the connection, and lets the device save its battery. Reloading
the JavaScript ends every connection too.

## Read, write, and watch

A device keeps its data in values, which Bluetooth calls characteristics, and
groups them in services. Both have a UUID: a short one from the
[Bluetooth standard](https://www.bluetooth.com/specifications/assigned-numbers/),
or a long one that the maker chose. Name a value by its device, service, and
own UUID:

```ts
const battery = { device, service: "180f", value: "2a19" };
const percent = new Uint8Array(await Bluetooth.read(battery))[0];

const light = {
  device,
  service: "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  value: "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
};
await Bluetooth.write(light, new Uint8Array([1, 255, 180, 0]));
```

The bytes mean what the device's maker says. Calls to one device wait for each
other, so you can start several at once. `write` resolves once the device
confirmed it, where the value has a confirmation.

`watch` gives you each change as the device tells it:

```ts
const changed = Bluetooth.onValueChanged(({ value, data }) => {
  if (value === "2a19") console.log(new Uint8Array(data)[0], "%");
});
await Bluetooth.watch(battery);
// Later:
await Bluetooth.unwatch(battery);
changed.remove();
```

A value that the device does not have, or that does not allow the call, fails with
`not-found`. The `readable`, `writable`, and `watchable` of `connect` tell
what each one allows.

To send more than one `write` carries, cut it into pieces of
`maxWriteLength(device)` bytes.

## In a browser

A browser does not let a page search. `chooseWeb` shows its own list, and the user
picks one device. Call it from a tap, and name every service that you will use:

```ts
import { Platform } from "react-native";

export async function chooseSensor() {
  if (Platform.OS !== "web") return;
  const chosen = await Bluetooth.chooseWeb({
    services: ["180d"],
    optionalServices: ["180f"],
  });
  return chosen && Bluetooth.connect(chosen.id); // null: closed the list
}
```

`chooseWeb` returns `null` when the user closes the list. After `chooseWeb`, every call but
`signal` is the same as on a phone. Chrome and Edge have Bluetooth, on computers and on Android; Safari
and Firefox do not, and `state` is `unavailable` there.

## Platform notes

- **iOS in the background**: add `bluetooth-central` to `UIBackgroundModes` under
  `ios.infoPlist`, and the connected devices keep telling their changes while the
  app is off the screen.
- **Android in the background**: a connection lasts while the app's process does.
- **Android ends a search without a word** when an app starts more than five of them
  in half a minute. When Android cannot start one for another reason, `startScan` fails
  with `failed`.
- **A device takes few connections**, often one. One that is connected to
  another phone does not announce itself, so a search does not find it.
- **Pairing** is the system's: when a value is protected, the first call shows the
  system's question.
- **The phone as the device**, which other phones connect to, is not part of the
  module.
