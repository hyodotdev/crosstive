# @crosstive/document-picker

Files and documents chosen or saved with the system's file browser, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web (part of it).

```ts
import { DocumentPicker } from "@crosstive/document-picker";

const [pdf] = await DocumentPicker.pick({ types: ["application/pdf"] });
if (pdf)
  console.log(pdf.name, pdf.size, new Date(pdf.modifiedAt ?? 0), pdf.uri);
```

## Install

```bash
npx crosstive add document-picker
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Uploading, reading, saving, `copy: false`, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/document-picker). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/document-picker/generated/reference.md),
which is generated from the module's Rust spec.
