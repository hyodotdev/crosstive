# @crosstive/tracking-transparency

Apple's permission to track the user across other companies' apps, implemented in Swift.

**Works on:** iOS, Apple TV.

```ts
import { TrackingTransparency } from "@crosstive/tracking-transparency";

// null where no such permission exists: Android and the web.
const asked = TrackingTransparency.permission() !== null;
const personalized =
  !asked || (await TrackingTransparency.requestPermission()) === "granted";
```

## Install

```bash
npx crosstive add tracking-transparency
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/tracking-transparency). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/tracking-transparency/generated/reference.md),
which is generated from the module's Rust spec.
