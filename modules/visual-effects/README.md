# @crosstive/visual-effects

Blurs what lies behind a part of the screen, draws it as Liquid Glass on
iOS 26 and Apple TV 26, and draws colors that flow into each other. Implemented
in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV, Web.

```tsx
import { BlurView } from "@crosstive/visual-effects";
import { StyleSheet, Text, View } from "react-native";

export function Caption() {
  return (
    <View style={{ padding: 16 }}>
      <BlurView style={styles.blur} intensity={0.6} />
      <Text>Text over a blurred photo</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  blur: { ...StyleSheet.absoluteFill, borderRadius: 16 },
});
```

`GlassView` works the same way, and draws a blur where the system has no
Liquid Glass. `MeshGradientView` draws a grid of colors as one soft picture.

## Install

```bash
npx crosstive add visual-effects
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Layout, props, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/visual-effects). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/visual-effects/generated/reference.md),
which is generated from the module's Rust spec.
