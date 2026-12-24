# @crosstive/local-discovery

Finds printers, speakers, and other phones on the same Wi-Fi by name, and lets them
find your React Native app. It speaks Bonjour, also called mDNS or zero
configuration, implemented in Swift and Kotlin.

**Works on:** iOS, Android, Apple TV.

```ts
import { LocalDiscovery } from "@crosstive/local-discovery";

/** Tells the address of every printer nearby. Call `remove` when done. */
export async function findPrinters(show: (host: string, port: number) => void) {
  const found = LocalDiscovery.onFound(async (service) => {
    const { host, port } = await LocalDiscovery.resolve(service);
    show(host, port);
  });
  await LocalDiscovery.startSearch("_ipp._tcp");
  return found;
}
```

## Install

```bash
npx crosstive add local-discovery
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/local-discovery). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/local-discovery/generated/reference.md),
which is generated from the module's Rust spec.
