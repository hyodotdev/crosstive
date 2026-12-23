---
title: Wifi
description: Save a Wi-Fi network for the user, connect to a camera or lamp that has its own Wi-Fi, and read the name of the current network. Implemented in Swift and Kotlin.
generated: api wifi
---

```bash
npx crosstive add wifi
```

On iOS the app needs two entitlements. Add them to `crosstive.json`, and turn on **Hotspot** and
**Access Wi-Fi Information** for the App ID in your Apple Developer account:

```json
{
  "ios": {
    "entitlements": {
      "com.apple.developer.networking.HotspotConfiguration": true,
      "com.apple.developer.networking.wifi-info": true
    }
  }
}
```

Android needs nothing more.

## Give people your Wi-Fi

For a café, a hotel, or an event. The system asks the user, and the phone then connects whenever the
network is near:

```tsx
import { Wifi } from "@crosstive/wifi";
import { Button } from "react-native";

export function GuestWifi() {
  if (!Wifi.canSave()) return null;
  return (
    <Button
      title="Join our Wi-Fi"
      onPress={() => Wifi.save({ name: "Tea House", password: "green-tea" })}
    />
  );
}
```

`save` returns `false` when the user refuses. Android needs version 11, and older phones have
`canSave() === false`: show the name and the password there.

## Set up a device

A new camera or lamp often opens a Wi-Fi of its own, through which your app tells it the password of the
home. `join` connects to it, and returns when the app can reach it:

```ts
import { Wifi } from "@crosstive/wifi";

export async function setUpCamera(home: { name: string; password: string }) {
  // Every camera ends its name with its own number.
  await Wifi.join({ name: "Camera-", isPrefix: true, password: "12345678" });
  try {
    await fetch("http://192.168.4.1/setup", {
      method: "POST",
      body: JSON.stringify(home),
    });
  } finally {
    await Wifi.leave("Camera-");
  }
}
```

`leave` takes the same `name` as `join`, also when it is only the beginning. On Android it ends the
question too while the user has not answered: `join` then fails with `not-joined`.

iOS ends the connection by itself when the app was in the background for more
than 15 seconds, or when the phone sleeps. Call `join` again when the user
comes back, before you send the device something secret.

Until `leave`, all traffic of the app goes to the device, so it has no internet. On Android the other apps
keep theirs, and `join` needs Android 10.

Such a device seldom has HTTPS, and both systems refuse `http://` addresses in a release build. On iOS,
allow those of the local network in `crosstive.json`:

```json
{
  "ios": {
    "infoPlist": {
      "NSAppTransportSecurity": { "NSAllowsLocalNetworking": true }
    }
  }
}
```

On Android, [allow the address of the device](/modules/transfer#allow-a-server-without-https), here
`192.168.4.1`.

Android tells you when the device goes away:

```ts
import { Wifi } from "@crosstive/wifi";
import { Platform } from "react-native";

if (Platform.OS === "android") {
  Wifi.onLostAndroid(({ name }) => console.log(`${name} is gone.`));
}
```

## The current network

The name of a network tells where the phone is, so both systems give it only to an app that may know the
exact location. Ask with `@crosstive/location`:

```bash
npx crosstive add location
```

```ts
import { Location } from "@crosstive/location";
import { Wifi } from "@crosstive/wifi";

export async function networkName() {
  await Location.requestPermission({ precise: true });
  const network = await Wifi.current();
  return network?.name ?? "No Wi-Fi, or no permission";
}
```

The user may choose the approximate location instead, and then there is no name.
iOS also gives it without the location for a network that your app saved or joined.

## Things to know

- No system lets an app connect without asking the user, or list the networks around an iPhone.
- `securityAndroid` is for a network that takes only WPA3. iOS finds out by itself.
- A simulator has no Wi-Fi. `canSave` is `false` there, and `current` returns `null`.
- To find a device that is already on the home's network, use `@crosstive/local-discovery`.
