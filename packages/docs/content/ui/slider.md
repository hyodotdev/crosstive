---
title: Slider
description: A handle to drag along a line, for a value where the exact number matters little.
generated: ui Slider, props Slider
---

## Turn off the swipe that goes back

On iOS 26 a drag to the right anywhere on a screen goes back to the one
before, and it wins over the slider. Turn the gesture off for a screen that
has a slider. The back button stays.

```tsx
import { Stack } from "@crosstive/router";

<Stack.Screen options={{ gestureEnabled: false }} />;
```

## Put it on a page that scrolls

A tap or a drag to the side moves the handle. A finger that moves up or down
scrolls the page and leaves the value as it is.

## Save the value

`onValueChange` runs while the handle moves. Send the value to a server in
`onSlidingComplete`, which runs once at the end.

## Say the value

A screen reader reads the plain number. `formatValue` gives it a unit, such as
"40 percent". The arrow keys and the gestures of a screen reader move the
handle by one `step`.
