# @crosstive/in-app-updates

Updates from Google Play while the app is in use, implemented in Kotlin.

**Works on:** Android.

```ts
import { InAppUpdates } from "@crosstive/in-app-updates";

const update = await InAppUpdates.check(); // null when up to date
if (update?.immediateAllowed && update.priority >= 4) {
  await InAppUpdates.start("immediate");
}
```

## Install

```bash
npx crosstive add in-app-updates
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/in-app-updates). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/in-app-updates/generated/reference.md),
which is generated from the module's Rust spec.
