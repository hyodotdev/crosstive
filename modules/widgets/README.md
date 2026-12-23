# @crosstive/widgets

Widgets on the Home Screen and the Lock Screen that the app fills from TypeScript.
Implemented in Swift and Kotlin; the app writes no SwiftUI and no Android layouts.

**Works on:** iOS, Android.

```ts
import { Widgets } from "@crosstive/widgets";

export async function showSteps(steps: number, goal: number) {
  await Widgets.show("Steps", [
    {
      rows: [
        { items: [{ text: steps.toLocaleString(), size: 34, weight: "bold" }] },
        { items: [{ progress: Math.min(steps / goal, 1), color: "#2B8A3E" }] },
      ],
    },
  ]);
}
```

## Install

```bash
npx crosstive add widgets
npm install
```

Name each widget in `crosstive.json`:

```json
{
  "widgets": [{ "name": "Steps", "title": "Steps" }]
}
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Examples and behavior are in the
[documentation](https://crosstive.hyo.dev/modules/widgets). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/widgets/generated/reference.md),
which is generated from the module's Rust spec.
