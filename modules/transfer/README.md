# @crosstive/transfer

File downloads and uploads with progress and cancel for React Native, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { FileSystem } from "@crosstive/file-system";
import { Transfer } from "@crosstive/transfer";

const file = await Transfer.download(
  "picture",
  "https://crosstive.hyo.dev/platforms.webp",
  FileSystem.documentDirectory() + "platforms.webp",
);
file.size; // bytes
```

## Install

```bash
npx crosstive add transfer file-system
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/transfer). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/transfer/generated/reference.md),
which is generated from the module's Rust spec.
