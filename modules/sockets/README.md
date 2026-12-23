# @crosstive/sockets

TCP, TLS, and UDP in a React Native app, for everything that does not speak HTTP:
printers, sensors, MQTT brokers, and other phones on the same Wi-Fi. Implemented in
Swift and Kotlin.

**Works on:** iOS, Android, Apple TV.

```ts
import { Sockets } from "@crosstive/sockets";

/** Prints a line on a receipt printer of the network. */
export async function print(host: string, line: string) {
  const { id } = await Sockets.connect(host, 9100);
  await Sockets.write(id, new TextEncoder().encode(`${line}\n`).buffer);
  await Sockets.close(id);
}
```

## Install

```bash
npx crosstive add sockets
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/sockets). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/sockets/generated/reference.md),
which is generated from the module's Rust spec.
