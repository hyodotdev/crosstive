# @crosstive/app-icon

Changes the app's icon to another one that came with the app, implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { AppIcon } from "@crosstive/app-icon";

await AppIcon.set("dark"); // a name under `alternateIcons` in crosstive.json
await AppIcon.set(null); // the usual icon
```

## Install

```bash
npx crosstive add app-icon
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Setup and examples are in the
[documentation](https://crosstive.hyo.dev/modules/app-icon). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/app-icon/generated/reference.md),
which is generated from the module's Rust spec.
