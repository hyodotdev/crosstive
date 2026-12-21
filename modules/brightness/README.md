# @crosstive/brightness

Reads and sets how bright the screen is while the app is in front, such as at
full brightness for a ticket's barcode, implemented in Swift and Kotlin. It
never changes the system's setting, so it needs no permission.

**Works on:** iOS, Android.

```ts
import { Brightness } from "@crosstive/brightness";

await Brightness.setBrightness(1); // full brightness
await Brightness.restore(); // the user's brightness again

const subscription = Brightness.onChanged(({ brightness }) => {
  // the user, auto-brightness, or the app changed it
});
```

## Install

```bash
npx crosstive add brightness
npm install
```

Then build the app again: `npm run ios` or `npm run android`. The module needs
no permission and no setup.

A screen example, following changes, what happens when the app leaves, and platform differences
are in the [documentation](https://crosstive.hyo.dev/modules/brightness). Every
member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/brightness/generated/reference.md),
which is generated from the module's Rust spec.
