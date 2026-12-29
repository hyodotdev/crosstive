---
title: VisualEffects
description: Blurs what lies behind a part of the screen, draws it as Liquid Glass on iOS 26 and Apple TV, and draws colors that flow into each other, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api visual-effects
---

```bash
npx crosstive add visual-effects
```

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

## Setup

Nothing. The views use what the system draws, so they add no library to the
app.

## How to lay it out

`BlurView` and `GlassView` have no children. Put one first in a container with
`StyleSheet.absoluteFill`, and the content after it:

1. The container has the size and the padding.
2. The effect fills it, and has the rounded corners: set `borderRadius` on the
   effect, since a browser does not clip a blur to its parent's corners, and
   glass bends light along its own edge.
3. What comes after it in the container is drawn on top and stays sharp.

An effect takes in everything the window draws before it: earlier siblings, the
screen's background, and the screen under a transparent one. It cannot see into
another window, so an effect inside of React Native's `Modal` blurs only what
is in that modal.

## Blur

| Prop        | Meaning                                                              |
| ----------- | -------------------------------------------------------------------- |
| `intensity` | How strong it is, from `0` to `1`. `0.5` unless set                  |
| `tint`      | `system` (the default) follows the app's appearance; `light`; `dark` |

A header that a list scrolls under:

```tsx
import { BlurView } from "@crosstive/visual-effects";
import { FlatList, StyleSheet, Text, View } from "react-native";

export function Inbox({ messages }: { messages: string[] }) {
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={messages}
        contentContainerStyle={{ paddingTop: 100 }}
        renderItem={({ item }) => <Text style={{ padding: 16 }}>{item}</Text>}
      />
      <View style={styles.header}>
        <BlurView style={StyleSheet.absoluteFill} intensity={0.8} />
        <Text style={styles.title}>Inbox</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { position: "absolute", top: 0, left: 0, right: 0, height: 100 },
  title: { marginTop: 60, textAlign: "center", fontWeight: "600" },
});
```

## Glass

`GlassView` draws Liquid Glass on iOS 26 and Apple TV 26, and a light blur
everywhere else, so one screen works on every system.

```tsx
import { GlassView } from "@crosstive/visual-effects";
import { Pressable, StyleSheet, Text } from "react-native";

export function PlayButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.button}>
      <GlassView style={[StyleSheet.absoluteFill, styles.round]} interactive />
      <Text style={styles.label}>Play</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { height: 52, paddingHorizontal: 28, justifyContent: "center" },
  round: { borderRadius: 26 },
  label: { fontWeight: "600" },
});
```

| Prop          | Meaning                                                                                |
| ------------- | -------------------------------------------------------------------------------------- |
| `variant`     | `regular` (the default) keeps text on it readable; `clear` is for controls on media    |
| `color`       | Colors the glass or the blur, as `#RRGGBB` or `#RRGGBBAA`. Keep it for the main button |
| `interactive` | The glass grows and shines under a finger. Only Liquid Glass does                      |
| `tint`        | `system` (the default), `light`, or `dark`                                             |

`VisualEffects.isGlassAvailable()` tells whether the system has Liquid Glass, for
a screen that should look different without it.

## Colors that flow

`MeshGradientView` lays colors on a grid and lets them flow into each other, for a
background or a cover. Name the colors row by row:

```tsx
import { MeshGradientView } from "@crosstive/visual-effects";
import { StyleSheet, Text, View } from "react-native";

export function Welcome() {
  return (
    <View style={{ flex: 1, justifyContent: "flex-end", padding: 24 }}>
      <MeshGradientView
        style={StyleSheet.absoluteFill}
        columns={2}
        colors={["#1B1B4B", "#3A2468", "#E4572E", "#FFB347"]}
      />
      <Text style={{ color: "white", fontSize: 40 }}>Good evening</Text>
    </View>
  );
}
```

`points` moves the colors off the even grid: one point for each color, from
`{ x: 0, y: 0 }` in the top left corner to `{ x: 1, y: 1 }` in the bottom right
one. With `transitionMs`, new colors and points take that many milliseconds to
arrive, so a timer that changes them makes the picture drift:

```tsx
import { useEffect, useState } from "react";
import { MeshGradientView } from "@crosstive/visual-effects";

export function Drift() {
  const [x, setX] = useState(0.3);
  useEffect(() => {
    const drift = setInterval(() => setX((last) => 1 - last), 4000);
    return () => clearInterval(drift);
  }, []);

  return (
    <MeshGradientView
      style={{ height: 240, borderRadius: 24 }}
      columns={3}
      colors={"#2F80ED #3F92F5 #2F80ED #6FB7FF #FFFFFF #6FB7FF #CDE9FF #EAF6FF #D6EEFF".split(
        " ",
      )}
      points={[
        { x: 0, y: 0 },
        { x: 0.5, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 0.5 },
        { x, y: 0.5 },
        { x: 1, y: 0.5 },
        { x: 0, y: 1 },
        { x: 0.5, y: 1 },
        { x: 1, y: 1 },
      ]}
      transitionMs={4000}
    />
  );
}
```

Colors are `#RRGGBB` or `#RRGGBBAA`. The view draws nothing when the colors do not
fill at least two rows of at least two columns, or when the points are not as
many as the colors.

## Plain gradients need no module

React Native draws CSS gradients itself, on every platform, through the
`backgroundImage` style. A shade that keeps a title readable over a photo:

```tsx
import { Text, View } from "react-native";

export function PhotoTitle({ title }: { title: string }) {
  return (
    <View
      style={{
        padding: 16,
        paddingTop: 48,
        backgroundImage: "linear-gradient(to bottom, transparent, #000000B0)",
      }}
    >
      <Text style={{ color: "white" }}>{title}</Text>
    </View>
  );
}
```

`radial-gradient(...)` works the same way.

## Platform notes

- **iOS and Apple TV** use `UIVisualEffectView`. When the user turns on Reduce
  Transparency, the system draws a plain color instead. Apple TV has one blur
  style, so `intensity` and `tint` change it less than on a phone.
- **Android 12 and later** blur on the graphics processor. The blur follows
  scrolling and animations behind it, frame by frame. A video in a
  `SurfaceView`, a map, and a web page are not part of the app's own drawing and
  stay out of the blur.
- **Android 11 and older** cannot blur a part of a window.
  `VisualEffects.isBlurAvailable()` is `false` there, and the views draw a denser
  color, which keeps text readable.
- **On the web** the views use CSS `backdrop-filter`. An ancestor with an
  `opacity` below 1, a `filter`, or a `mask` limits what a browser lets the
  effect see.
- **Many effects on one screen** cost drawing time on every platform. Use one
  for a bar or a card, not one for each row of a list.
- An opacity below 1 on the effect or on a container of it turns the effect off
  on iOS. Animate `intensity` through state, or fade the content on top.
