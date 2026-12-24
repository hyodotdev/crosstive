# @crosstive/system-ui

The launch screen, the color behind the app, and Android's navigation bar, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { SystemUi } from "@crosstive/system-ui";

SystemUi.setBackgroundColor("#212121");
```

## Install

```bash
npx crosstive add system-ui
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/system-ui). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/system-ui/generated/reference.md),
which is generated from the module's Rust spec.
