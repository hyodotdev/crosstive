# @crosstive/controls

The system's own slider, segmented control, picker, and menu as React Native views, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```tsx
import { Slider } from "@crosstive/controls";
import { useState } from "react";

export function Volume() {
  const [volume, setVolume] = useState(0.5);
  return (
    <Slider
      style={{ height: 40 }}
      value={volume}
      onChanged={({ value }) => setVolume(value)}
    />
  );
}
```

## Install

```bash
npx crosstive add controls
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/controls). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/controls/generated/reference.md),
which is generated from the module's Rust spec.
