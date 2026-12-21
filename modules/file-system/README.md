# @crosstive/file-system

Reads and writes the app's files in React Native, with one Rust implementation on iOS, Android, Apple TV, and the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { FileSystem } from "@crosstive/file-system";

const notes = FileSystem.documentDirectory() + "notes.json";
await FileSystem.writeText(notes, JSON.stringify({ title: "Hello" }));
await FileSystem.readText(notes); // '{"title":"Hello"}'
```

## Install

```bash
npx crosstive add file-system
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install`.

Behavior and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/file-system). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/file-system/generated/reference.md),
which is generated from the module's Rust spec.
