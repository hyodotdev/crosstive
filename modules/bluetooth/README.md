# @crosstive/bluetooth

Finds Bluetooth Low Energy devices, connects to them, and reads, writes, and
watches their values, implemented in Swift and Kotlin, and in TypeScript on the
web.

**Works on:** iOS, Android, Apple TV, Web (part of it).

```ts
import { Bluetooth } from "@crosstive/bluetooth";

// A heart rate sensor, with the short UUIDs of the Bluetooth standard
export async function followHeartRate(device: string) {
  await Bluetooth.connect(device);
  Bluetooth.onValueChanged(({ bytes }) => {
    const view = new DataView(bytes);
    // The first bit tells whether the number takes one byte or two.
    const isLong = view.getUint8(0) & 1;
    const beats = isLong ? view.getUint16(1, true) : view.getUint8(1);
    console.log(`${beats} beats a minute`);
  });
  await Bluetooth.watch({ device, service: "180d", value: "2a37" });
}
```

## Install

```bash
npx crosstive add bluetooth
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/bluetooth). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/bluetooth/generated/reference.md),
which is generated from the module's Rust spec.
