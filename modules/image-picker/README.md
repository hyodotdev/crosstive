# @crosstive/image-picker

Photos and videos chosen in the system's own picker or taken with its camera,
implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web (part of it).

```ts
import { Platform } from "react-native";
import { ImagePicker } from "@crosstive/image-picker";

const photos = await ImagePicker.pick({ limit: 5 }); // [] when closed
const avatar = await ImagePicker.pickCropped({ width: 1, height: 1 });
if (Platform.OS !== "web" && !Platform.isTV) {
  const taken = await ImagePicker.capture(); // null when closed
}
```

## Install

```bash
npx crosstive add image-picker
npm install
```

Set `NSCameraUsageDescription` and `NSMicrophoneUsageDescription` under
`ios.infoPlist` in `crosstive.json`.

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/image-picker). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/image-picker/generated/reference.md),
which is generated from the module's Rust spec.
