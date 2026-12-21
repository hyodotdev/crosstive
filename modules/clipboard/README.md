# @crosstive/clipboard

Copy and paste text, HTML, and pictures through the system clipboard, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web (part of it).

```ts
import { Clipboard } from "@crosstive/clipboard";

await Clipboard.setText("ABC-123", {});
const pasted = await Clipboard.text(); // null when the clipboard holds no text
const { image } = await Clipboard.contents(); // asks the user nothing
```

## Install

```bash
npx crosstive add clipboard
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, the paste prompts, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/clipboard). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/clipboard/generated/reference.md),
which is generated from the module's Rust spec.
