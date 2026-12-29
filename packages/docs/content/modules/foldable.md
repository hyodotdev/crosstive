---
title: Foldable
description: How far a folding phone is open, the angle of its hinge, and where the fold lies in your app's window. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api foldable
---

```bash
npx crosstive add foldable
```

```ts
import { Foldable } from "@crosstive/foldable";

const state = await Foldable.state();
// {posture: "half-open", angle: 110, fold: {direction: "horizontal", y: 420, ...}}
// null on a device that does not fold

const subscription = Foldable.onChanged(({ state }) => {
  // Once for each change; not called for the state now.
});
// When the screen goes away:
subscription.remove();
```

## Setup

Nothing. No permission is needed.

## Where it works

| Where   | What tells                                                                                      |
| ------- | ----------------------------------------------------------------------------------------------- |
| iOS     | iOS 27.1 or newer, in an app built with Xcode 27.1 or newer.                                    |
| Android | The fold on every foldable. The angle from Android 11 on, on phones with a sensor in the hinge. |
| Web     | Chrome and other Chromium browsers, while the device is bent or its screen has a gap. No angle. |

On every other phone, tablet, and browser `state` is `null` and `onChanged` is never called. On Apple TV
`state` rejects with `unavailable`. So write the layout for one screen first, and add the fold to it.

## Lay out both halves

A phone that stands half open on a table shows two screens in one window. `fold.partsWindow` says when
to treat it so. This component fills the window and puts one part of the screen on each side:

```tsx
import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import { Foldable, type FoldState } from "@crosstive/foldable";

function useFold(): FoldState | null {
  const [state, setState] = useState<FoldState | null>(null);
  useEffect(() => {
    const subscription = Foldable.onChanged(({ state }) => setState(state));
    void Foldable.state().then(setState);
    return () => subscription.remove();
  }, []);
  return state;
}

export function TwoParts(props: { first: ReactNode; second: ReactNode }) {
  const fold = useFold()?.fold;
  const parts = fold?.partsWindow ? fold : null;
  const besides = parts?.direction === "vertical";
  return (
    <View style={{ flex: 1, flexDirection: besides ? "row" : "column" }}>
      <View
        style={
          !parts
            ? { flex: 1 }
            : besides
              ? { width: parts.x }
              : { height: parts.y }
        }
      >
        {props.first}
      </View>
      {parts && <View style={{ width: parts.width, height: parts.height }} />}
      <View style={{ flex: 1 }}>{props.second}</View>
    </View>
  );
}
```

The fold is measured from the window's top left corner. For a component that starts elsewhere, subtract
where it starts: `ref.current.measureInWindow` tells it.

## Follow the hand

`angle` runs from 0 to 180 while the user opens the phone, for an effect such as a page that turns. A
phone that folds back goes on past 180, so limit it for such an effect: `Math.min(angle, 180) / 180`. The
system decides how often it changes. For the layout use `posture` and `fold`, which change once.

## Things to know

- A closed phone with an outer screen says `closed` and has no `fold`: the window is on the outer screen.
- On Android without a sensor in the hinge, `state` is `null` while the app is on the outer screen, or in
  split screen on one side of the fold.
- An app in split screen may lie on one side of the fold. `fold` is `null` then, and `posture` still tells
  how far the phone is open.
- On the web the page needs no permission. A flat foldable looks like any other screen there.
- To try it without such a phone, use a foldable virtual device of Android Studio, or the iPhone Duo in
  Xcode's simulator.
