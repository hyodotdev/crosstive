# @crosstive/image-picker

Photos and videos chosen in the system's own picker, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```ts
import { ImagePicker } from "@crosstive/image-picker";

const photos = await ImagePicker.pick("images", 5); // [] when closed
const avatar = await ImagePicker.pickCropped({ width: 1, height: 1 });
```

## Install

```bash
npx crosstive add image-picker
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/image-picker). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/image-picker/generated/reference.md),
which is generated from the module's Rust spec.
