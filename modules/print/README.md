# @crosstive/print

Prints HTML, PDFs, and pictures with the system's print screen, and makes PDFs
from HTML. Implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web (part of it).

```ts
import { Platform } from "react-native";
import { Print } from "@crosstive/print";

await Print.html("<h1>Receipt</h1>", { name: "Receipt 1042" });
if (Platform.OS !== "web" && !Platform.isTV) {
  const { uri, pages } = await Print.pdf("<h1>Receipt</h1>");
  await Print.file(uri);
}
```

## Install

```bash
npx crosstive add print
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/print). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/print/generated/reference.md),
which is generated from the module's Rust spec.
