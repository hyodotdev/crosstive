# @crosstive/share-receiver

Puts the app in the share sheet of other apps and hands it the photos, links, text, and files they share. Implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { ShareReceiver } from "@crosstive/share-receiver";

ShareReceiver.onReceived(({ url, text, files }) => {
  console.log(url, text, files.length);
});
```

## Install

```bash
npx crosstive add share-receiver
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Examples and behavior are in the
[documentation](https://crosstive.hyo.dev/modules/share-receiver). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/share-receiver/generated/reference.md),
which is generated from the module's Rust spec.
