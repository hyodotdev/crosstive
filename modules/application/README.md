# @crosstive/application

The identifier, version, and build of the installed app, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { Application } from "@crosstive/application";

Application.id(); // "dev.example.myapp"
Application.version(); // "1.2.0"
Application.build(); // "42"
```

## Install

```bash
npx crosstive add application
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/application). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/application/generated/reference.md),
which is generated from the module's Rust spec.
