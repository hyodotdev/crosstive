---
title: Network
description: Whether the device has a network, which kind, whether it costs money or saves data, when that changes, the mobile network's generation and carrier, and the device's IP address. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api network
---

```bash
npx crosstive add network
```

```ts
import { Network } from "@crosstive/network";

const state = await Network.state();
// {connected: true, internetReachable: true, kind: "wifi", expensive: false, constrained: false}

const subscription = Network.onChanged((state) => {
  // Once for each change; not called for the state now.
});
// When the screen goes away:
subscription.remove();
```

## Setup

Nothing. The Android permissions to read the network and phone state are added
for you, and the user is not asked for them. iOS and the web need no permission.

## What the state says

| Field               | Meaning                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `connected`         | The device has a network the app's traffic can use.                                                          |
| `internetReachable` | The system checked that this network reaches the internet. `null` where the system does not check.           |
| `kind`              | `wifi`, `cellular`, `ethernet`, `vpn`, `other`, or `none` when `connected` is `false`.                       |
| `expensive`         | Data may cost money or be limited: a mobile network, a personal hotspot, a metered Wi-Fi. `null` on the web. |
| `constrained`       | The user asked to save data: Low Data Mode on iOS, Data Saver on Android and in Chrome. `null` when unknown. |

### Connected is not the same as online

`connected: true` means there is a network, not that a request will succeed.
The usual cases where it does not:

- **A captive portal**: hotel or airport Wi-Fi that shows a sign-in page
  until the user accepts its terms. Every request gets that page.
- **A network with no way out**: a router whose own internet line is down.

Android finds these: on each new network it requests a check page, Google's
unless the device maker set another, and sets `internetReachable` to `true`
only when the page comes back unchanged. On a
captive portal it is `false` until the user signs in, and the system shows a
notification to do so. iOS, Apple TV, and browsers do not report this check, so
`internetReachable` is `null` there.

To know for sure, make the request and handle its failure. Use
`connected: false` to skip a request that cannot work, and to tell the user
why.

## Listening for changes

`onChanged` reports changes only: read `state()` for the connection now, then
listen. Each call carries the whole new state. A change the state does not
show, such as a new IP address on the same Wi-Fi, does not call it.

A reload of the JavaScript removes the listeners. The system tells the module
about changes; nothing polls.

## A hook for the state

This hook is not part of the module; copy it into your app.

```tsx
import { Network, type NetworkState } from "@crosstive/network";
import { useEffect, useState } from "react";

/** The network state, or null until the first answer. */
export function useNetworkState(): NetworkState | null {
  const [state, setState] = useState<NetworkState | null>(null);
  useEffect(() => {
    const subscription = Network.onChanged(setState);
    // A change that arrives first is newer than this answer.
    Network.state().then((now) => setState((seen) => seen ?? now));
    return () => subscription.remove();
  }, []);
  return state;
}
```

## An offline banner

```tsx
import { StyleSheet, Text } from "react-native";
import { useNetworkState } from "./useNetworkState";

export function OfflineBanner() {
  const network = useNetworkState();
  if (network === null) return null;
  const message = !network.connected
    ? "You are offline. Changes are sent when you reconnect."
    : network.internetReachable === false // Android only
      ? "This network does not reach the internet. Sign in to the Wi-Fi or choose another network."
      : null;
  if (message === null) return null;
  return <Text style={styles.banner}>{message}</Text>;
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: "#333",
    color: "#fff",
    padding: 8,
    textAlign: "center",
  },
});
```

## Saving data

Load less when `expensive` or `constrained` is `true`: smaller images, no
video autoplay, no prefetching.

```ts
import { Network } from "@crosstive/network";

const { expensive, constrained } = await Network.state();
const quality = expensive || constrained ? "low" : "high";
```

## The mobile network

`cellular()` describes the mobile network the phone is registered in, also while
Wi-Fi carries the traffic, and returns `null` without one: no SIM, no signal, or
airplane mode.

```ts
import { Platform } from "react-native";
import { Network } from "@crosstive/network";

if (Platform.OS !== "web") {
  const mobile = await Network.cellular();
  // {generation: "fifth", carrierAndroid: "SKTelecom", countryAndroid: "KR", operatorCodeAndroid: "45005"}
  const slow =
    mobile?.generation === "second" || mobile?.generation === "third";
}
```

| Field                 | iOS                    | Android                                                                  |
| --------------------- | ---------------------- | ------------------------------------------------------------------------ |
| `generation`          | `second` to `fifth`    | From Android 13, else `null`. 5G that runs over a 4G network is `fourth` |
| `carrierAndroid`      | `null`: Apple hides it | The name of the network's operator                                       |
| `countryAndroid`      | `null`                 | Where the network is, which differs from the SIM's country while roaming |
| `operatorCodeAndroid` | `null`                 | The mobile country code and network code together                        |

## The device's IP address

`ipAddress()` returns the device's address on the network the app's traffic
uses: IPv4 when it has one, else IPv6, and `null` without a network. It is the
address inside the local network, such as `192.168.0.12`, not the one a server
sees; ask your server for that. With a VPN on, it is the address the VPN gave
the device.

```ts
import { Platform } from "react-native";
import { Network } from "@crosstive/network";

// A browser does not tell the page its address.
if (Platform.OS !== "web") {
  const address = await Network.ipAddress(); // "192.168.0.12" or null
}
```

## Airplane mode on Android

`isAirplaneModeAndroid()` tells why there is no network, so the app can say
"Turn off airplane mode" instead of "You are offline". The user can turn Wi-Fi
back on in airplane mode, so it is not the same as `connected: false`.

```ts
import { Alert, Platform } from "react-native";
import { Network } from "@crosstive/network";

const { connected } = await Network.state();
if (!connected && Platform.OS === "android") {
  const airplane = await Network.isAirplaneModeAndroid();
  Alert.alert(airplane ? "Turn off airplane mode" : "You are offline");
}
```

iOS does not let an app read airplane mode.

## Platform notes

- **iOS and Apple TV** read the path the system picks for the app's traffic.
  A path that needs a connection to come up first, such as an on-demand VPN,
  reports `connected: false` until it is up. The simulator follows the Mac's
  network.
- **`vpn` on iOS** is a guess: the system has no VPN flag, so the module reports
  `vpn` when the path prefers a tunnel interface (`utun`, `ipsec`, or `ppp`).
  iCloud Private Relay is not a VPN and does not count. On Android the system
  marks VPNs, and `vpn` wins over the network under it.
- **Android** reports `connected: false` while the system blocks the network
  for the app, for example under Data Saver in the background. `constrained`
  is `true` when Data Saver limits this app on a metered network; an app the
  user exempted from Data Saver gets `false`. A USB network counts as
  `ethernet` from Android 12.
- **On the web** `connected` is `navigator.onLine`. `kind` comes from
  `navigator.connection.type`, which only Chrome on Android and ChromeOS have;
  elsewhere a connected browser reports `other`. `constrained` is Chrome's
  Data Saver (`saveData`), `null` in Safari and Firefox.
- **`ipAddress` skips link-local IPv6 addresses** (`fe80::`), which only
  reach the same network segment.
- **Errors.** `state` and `onChanged` never fail; with no network, `state()`
  resolves with `connected: false` and `kind: "none"`. The only error is
  `unavailable`, from a member the platform does not have.

| Code          | When                                                                                                  |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| `unavailable` | `ipAddress` on the web; `cellular` on tvOS and the web; `isAirplaneModeAndroid` on iOS, tvOS, the web |
