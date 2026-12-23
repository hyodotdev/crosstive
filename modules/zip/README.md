# @crosstive/zip

Makes, opens, and reads ZIP files, with passwords and progress. Implemented
once in Rust, so every platform writes the same file.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { FileSystem } from "@crosstive/file-system";
import { Zip } from "@crosstive/zip";

const photos = `${FileSystem.documentDirectory()}photos`;
const zip = `${FileSystem.cacheDirectory()}photos.zip`;

await Zip.pack([photos], zip, { password: "correct horse battery staple" });
```

## Install

```bash
npx crosstive add zip
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/zip). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/zip/generated/reference.md),
which is generated from the module's Rust spec.
