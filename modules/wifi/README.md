# @crosstive/wifi

Wi-Fi for React Native: save a network for the user, connect to a device that has its own Wi-Fi, and read the name of the current network.
Implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { Wifi } from "@crosstive/wifi";

await Wifi.save({ name: "Tea House", password: "green-tea-2026" });
```

## Install

```bash
npx crosstive add wifi
npm install
```

iOS needs an entitlement, which the
[documentation](https://crosstive.hyo.dev/modules/wifi) shows. Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/wifi/generated/reference.md),
which is generated from the module's Rust spec.
