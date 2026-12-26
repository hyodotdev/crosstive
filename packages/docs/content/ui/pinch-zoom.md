---
title: PinchZoom
description: A picture, or any view, to zoom with two fingers and move with one.
generated: ui PinchZoom, props PinchZoom
---

## Zoom from a button

A `ref` gives `setValues`.

```tsx
import { PinchZoom, type PinchZoomRef } from "@crosstive/ui/pinch-zoom";

const zoom = useRef<PinchZoomRef>(null);

<PinchZoom ref={zoom} accessibilityLabel="Photo">
  <Image source={photo} style={{ width: 320, height: 240 }} />
</PinchZoom>
<Button
  text="Reset"
  onPress={() => zoom.current?.setValues({ scale: 1, translate: { x: 0, y: 0 } })}
/>
```

With an `accessibilityLabel` a screen reader and the keyboard can zoom too.

## Inside a pager

Stop the pager in `onInteractionStart` and let it go in `onInteractionEnd`, so a
drag on a zoomed picture does not turn the page.
