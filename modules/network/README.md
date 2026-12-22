# @crosstive/network

Whether the device has a network, which kind it is, whether it costs money or
saves data, when that changes, the mobile network's generation and carrier,
and the device's IP address. Implemented in Swift and Kotlin, and in
TypeScript on the web.

**Works on:** iOS, Android, Apple TV (part of it), Web (part of it).

```ts
import { Network } from "@crosstive/network";

const { connected, kind } = await Network.state(); // true, "wifi"

const subscription = Network.onChanged((state) => {
  // Each change; call state() for the connection now.
});
subscription.remove();
```

## Install

```bash
npx crosstive add network
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/network). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/network/generated/reference.md),
which is generated from the module's Rust spec.
