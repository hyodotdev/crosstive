# @crosstive/haptics

Short taps and vibration patterns, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```ts
import { Haptics } from "@crosstive/haptics";

Haptics.impact("light"); // a button went down
Haptics.selection(); // another tab or value is selected
Haptics.notification("success"); // a task ended well
```

## Install

```bash
npx crosstive add haptics
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/haptics). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/haptics/generated/reference.md),
which is generated from the module's Rust spec.
