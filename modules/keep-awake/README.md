# @crosstive/keep-awake

Keeps the screen from dimming and locking while the app needs it, implemented in Swift and Kotlin, and in TypeScript on the web with the Screen Wake Lock API.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { KeepAwake } from "@crosstive/keep-awake";

await KeepAwake.activate("video"); // the screen stays on
await KeepAwake.deactivate("video");
```

## Install

```bash
npx crosstive add keep-awake
npm install
```

Then build the app again: `npm run ios` or `npm run android`. The module needs
no permission and no setup.

Tags, a React hook, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/keep-awake). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/keep-awake/generated/reference.md),
which is generated from the module's Rust spec.
