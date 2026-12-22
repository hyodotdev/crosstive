# @crosstive/symbols

Draws Apple's SF Symbols, with their weights, colors, and animations.
Implemented in Swift.

**Works on:** iOS, Apple TV.

```tsx
import { SymbolView } from "@crosstive/symbols";

export function Favorite() {
  return (
    <SymbolView
      style={{ width: 32, height: 32 }}
      name="heart.fill"
      colors={["#E0245E"]}
    />
  );
}
```

On Android and the web it draws nothing, so give those platforms an icon of
their own.

## Install

```bash
npx crosstive add symbols
npm install
```

Then build the app again: `npm run ios`. An app whose native projects you
maintain by hand runs `pod install` and `npx crosstive doctor`, which names
what to add.

Colors, animations, and an icon for the other platforms are in the
[documentation](https://crosstive.hyo.dev/modules/symbols). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/symbols/generated/reference.md),
which is generated from the module's Rust spec.
