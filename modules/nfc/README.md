# @crosstive/nfc

Reads and writes NFC tags held to the phone, implemented in Swift and Kotlin,
and in TypeScript on the web.

**Works on:** iOS, Android, Web (part of it).

```ts
import { Nfc } from "@crosstive/nfc";

export async function openTag() {
  const tag = await Nfc.read({ messageIOS: "Hold the tag to the phone" });
  // null: the user closed the sheet
  return tag?.records.find(({ url }) => url !== null)?.url;
}
```

## Install

```bash
npx crosstive add nfc
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/nfc). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/nfc/generated/reference.md),
which is generated from the module's Rust spec.
