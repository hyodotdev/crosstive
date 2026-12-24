---
title: Symbols
description: Draws Apple's SF Symbols, with their weights, colors, and animations. Implemented in Swift.
generated: api symbols
---

```bash
npx crosstive add symbols
```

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

The names are in Apple's free [SF Symbols app](https://developer.apple.com/sf-symbols/).
The view needs a size, and draws the symbol in its middle. `size` is the size of
the text it fits beside, `24` unless set.

## Setup

None. The symbols are part of iOS and tvOS, so they add nothing to your app's
size.

## An icon for every platform

Apple allows SF Symbols on its own systems only. On Android and the web a
`SymbolView` is empty, so draw an icon of your own there:

```tsx
import { SymbolView } from "@crosstive/symbols";
import { Image, Platform } from "react-native";

export function TrashIcon() {
  const style = { width: 24, height: 24 };
  return Platform.OS === "ios" ? (
    <SymbolView style={style} name="trash" />
  ) : (
    <Image style={style} source={require("./trash.png")} />
  );
}
```

`Platform.OS` is `"ios"` on Apple TV too.

## Colors

`colors` takes `#RRGGBB` or `#RRGGBBAA`. Without it, the symbol is black on a
light screen and white on a dark one. `rendering` sets how the colors are used:

| Rendering      | Colors                                                      |
| -------------- | ----------------------------------------------------------- |
| `monochrome`   | The first one everywhere. Used unless set                   |
| `hierarchical` | The first one, fainter for layers further back              |
| `palette`      | One for each layer, up to three                             |
| `multicolor`   | The symbol's own, such as a yellow sun behind a white cloud |

```tsx
import { SymbolView } from "@crosstive/symbols";

export function AddPerson() {
  return (
    <SymbolView
      style={{ width: 44, height: 44 }}
      name="person.crop.circle.badge.plus"
      size={36}
      rendering="palette"
      colors={["#34C759", "#8E8E93"]}
    />
  );
}
```

## Levels and movement

Some symbols show a level from `0` to `1`, such as `wifi` and
`speaker.wave.3`. `animation` moves the symbol until you unset it:

```tsx
import { SymbolView } from "@crosstive/symbols";
import { View } from "react-native";

export function Signal({
  strength,
  searching,
}: {
  strength: number;
  searching: boolean;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`Signal ${Math.round(strength * 100)}%`}
    >
      <SymbolView
        style={{ width: 32, height: 32 }}
        name="wifi"
        level={searching ? undefined : strength}
        animation={searching ? "variable-color" : undefined}
      />
    </View>
  );
}
```

| Animation                               | From   |
| --------------------------------------- | ------ |
| `pulse`, `variable-color`               | iOS 17 |
| `breathe`, `rotate`, `wiggle`, `bounce` | iOS 18 |

An older iOS draws the symbol without the movement, and before iOS 16 without
the level. Apple TV has the same version numbers.

## Newer symbols

Each iOS version adds symbols, and a `SymbolView` with a name the system does not
know is empty. Ask first when your app also runs on older versions:

```ts
import { Symbols } from "@crosstive/symbols";

export const sparkles = Symbols.exists("sparkles.2")
  ? "sparkles.2"
  : "sparkles";
```

## Accessibility

A screen reader skips a `SymbolView`. Give the button or the `View` around it an
`accessibilityLabel`, as in the example above.
