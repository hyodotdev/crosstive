# @crosstive/sharing

The system's share sheet with text, a link, or files, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```ts
import { Sharing } from "@crosstive/sharing";

const { completed, target } = await Sharing.share({
  url: "https://crosstive.hyo.dev",
  title: "Crosstive",
});
```

A file whose name has no extension shares with `mimeType`, such as
`{ files: [uri], mimeType: "application/pdf" }`.

## Install

```bash
npx crosstive add sharing
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/sharing). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/sharing/generated/reference.md),
which is generated from the module's Rust spec.
