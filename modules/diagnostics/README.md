# @crosstive/diagnostics

Tells why your React Native app crashed or froze for a user, how long it takes to start, and how much memory it uses, without any service. Implemented in Swift with MetricKit, in Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV (part of it), Web (part of it).

```ts
import { Diagnostics } from "@crosstive/diagnostics";
import { Platform } from "react-native";

/** Sends what went wrong in earlier runs to your own server. */
export async function sendReports() {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return;
  for (const report of await Diagnostics.reports()) {
    const { ok } = await fetch("https://example.com/reports", {
      method: "POST",
      body: JSON.stringify({ platform: Platform.OS, ...report }),
    });
    if (ok) await Diagnostics.remove([report.id]);
  }
}
```

The module sends nothing by itself. Apple TV and the web have no reports; the
start times work everywhere.

## Install

```bash
npx crosstive add diagnostics
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

The guide is in the [documentation](https://crosstive.hyo.dev/modules/diagnostics).
Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/diagnostics/generated/reference.md),
which is generated from the module's Rust spec.
