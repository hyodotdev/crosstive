---
title: LocalDiscovery
description: Finds printers, speakers, and other phones on the same network by name, and lets them find your app. Implemented in Swift and Kotlin.
generated: api local-discovery
---

```bash
npx crosstive add local-discovery
```

```tsx
import { useEffect, useState } from "react";
import { FlatList, Text } from "react-native";
import { LocalDiscovery, type Service } from "@crosstive/local-discovery";

const PRINTERS = "_ipp._tcp";

export function Printers() {
  const [printers, setPrinters] = useState<Service[]>([]);

  useEffect(() => {
    const without = (all: Service[], gone: Service) =>
      all.filter(({ name }) => name !== gone.name);
    const found = LocalDiscovery.onFound((service) =>
      setPrinters((all) => [...without(all, service), service]),
    );
    const lost = LocalDiscovery.onLost((service) =>
      setPrinters((all) => without(all, service)),
    );
    LocalDiscovery.startSearch(PRINTERS).catch(console.warn);
    return () => {
      found.remove();
      lost.remove();
      LocalDiscovery.stopSearch(PRINTERS);
    };
  }, []);

  return (
    <FlatList
      data={printers}
      keyExtractor={({ name }) => name}
      renderItem={({ item }) => <Text>{item.name}</Text>}
    />
  );
}
```

Devices announce themselves on their network with a name and a type. The system calls
it Bonjour on iOS and network service discovery on Android, and both find each other.

## Setup

- **iOS and Apple TV** want every type you search or announce in the app, and a text
  that tells the user why. Set both in `crosstive.json` and build the app again:

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSBonjourServices": ["_ipp._tcp", "_my-game._tcp"],
        "NSLocalNetworkUsageDescription": "The app finds your printer and other players."
      }
    }
  }
  ```

  The user is asked at the first search. A type that is not in the list fails with
  `permission-denied`, and so does every search after the user said no.

- **Android** needs nothing from you: the build adds the permissions.
- **The web** cannot look around the network, so every call fails with `unavailable`
  there.

## Types

A type is an underscore, a short name, and `._tcp` or `._udp`:

| Type               | Who announces it               |
| ------------------ | ------------------------------ |
| `_ipp._tcp`        | Printers                       |
| `_airplay._tcp`    | Apple TVs and AirPlay speakers |
| `_googlecast._tcp` | Chromecasts and Android TVs    |
| `_hap._tcp`        | HomeKit devices                |
| `_http._tcp`       | Devices with a web page        |

For your own app, choose a name of at most 15 letters, digits, and hyphens.

## Connect

`resolve` tells where a service is. Addresses change, so ask right before you
connect, not when it is found. `details` holds what else it tells, such as the model
of a printer.

```ts
import { LocalDiscovery, type Service } from "@crosstive/local-discovery";
import { Sockets } from "@crosstive/sockets";

export async function join(game: Service) {
  const { host, port, details } = await LocalDiscovery.resolve(game);
  console.log(`Level ${details.level}`);
  return Sockets.connect(host, port);
}
```

[Sockets](/modules/sockets) is a module of its own: `npx crosstive add sockets`. A
service that is gone fails with `not-found` after 10 seconds. Before Android 14 the phone
asks one service at a time, so several `resolve`s wait for each other.

`host` is an IPv4 address where the service has one. An IPv6 address may end with the
interface that leads to it, such as `fe80::1%wlan0`; pass it on as it is.

## Let others find the app

```ts
import { LocalDiscovery } from "@crosstive/local-discovery";
import { Sockets } from "@crosstive/sockets";

/** Opens a game that other phones on the Wi-Fi can join. */
export async function host(name: string) {
  const { id, port } = await Sockets.listen();
  const game = await LocalDiscovery.announce({
    name,
    serviceType: "_my-game._tcp",
    port,
    details: { level: "3" },
  });
  return {
    id,
    // Another device may have the name already.
    name: game.name,
    stop: () => LocalDiscovery.stopAnnouncing(game),
  };
}
```

`announce` fails with `invalid-input` for an empty name, port 0, and details that are too
long: a detail and its name have at most 254 bytes, and all of them together 1300. The
name of a detail is plain ASCII without `=`.

A search in the same app finds its own announcement too. Compare the name that
`announce` returned to leave it out.

## Platform notes

- **In the background** iOS stops both: others lose the service, and a search tells
  nothing. Start again when the app comes back: a service with the same name, type, and
  port replaces the one before.
- **A guest Wi-Fi** often keeps its devices from each other, and then nothing is found.
- **When the app's JavaScript starts again**, searches and announcements end.
- **Without a `name`**, `announce` uses the name of the device. From iOS 16 on apps see
  only `iPhone`, so give one that the user knows.
