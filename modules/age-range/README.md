# @crosstive/age-range

The user's age range, which the user or a guardian told Apple or Google Play, implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { AgeRange } from "@crosstive/age-range";

const age = await AgeRange.request([13, 16, 18]); // null when it is not shared
const isAdult = age !== null && age.atLeast >= 18;
```

It needs iOS 26, or Android with Google Play. No birthday is shared.

## Install

```bash
npx crosstive add age-range
npm install
```

iOS needs the entitlement `com.apple.developer.declared-age-range` under
`ios.entitlements` in `crosstive.json`. Then build the app again: `npm run ios`
or `npm run android`. An app whose native projects you maintain by hand runs
`pod install` and `npx crosstive doctor`, which names what to add.

Setup, the rules of both stores, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/age-range). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/age-range/generated/reference.md),
which is generated from the module's Rust spec.
