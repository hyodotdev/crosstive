# @crosstive/document-scanner

Opens the system's document scanner and returns the pages as pictures, and as a
PDF. Implemented in Swift with VisionKit and in Kotlin with ML Kit.

**Works on:** iOS, Android.

```ts
import { DocumentScanner } from "@crosstive/document-scanner";

const document = await DocumentScanner.scan({ pdf: true });
if (document !== null) {
  console.log(document.pages.length, document.pdfUri);
}
```

On iOS the app says why it uses the camera: `NSCameraUsageDescription` under
`ios.infoPlist` in `crosstive.json`.

## Install

```bash
npx crosstive add document-scanner
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/document-scanner). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/document-scanner/generated/reference.md),
which is generated from the module's Rust spec.
