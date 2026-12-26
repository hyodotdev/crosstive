---
title: Fab
description: A floating button that spreads out a list of actions above itself.
generated: ui Fab, props Fab
---

## Open and close it

The button does not open itself. Keep `isActive` in state and flip it in
`onPressFab`. The actions stay open after one is pressed, so set `isActive` to
`false` in `onPressItem` when the choice is final.

Every action needs words for people who use a screen reader. Pass an object
with `icon` and `accessibilityLabel` instead of the name of the icon alone.

## One action, clear of the edge

Without `icons` it is a plain floating button. Say what it does in `labels`. In
a screen that reaches the bottom edge, add the space the phone keeps free there:

```tsx
// app/index.tsx
import { Fab } from "@crosstive/ui";
import { useRouter } from "@crosstive/router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function AddButton() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  return (
    <Fab
      labels={{ open: "Add an expense" }}
      onPressFab={() => router.push("/add")}
      style={{ bottom: bottom + 10 }}
    />
  );
}
```

Put it after the list in the same view, so that it floats above the list. A
[message](/ui/snackbar) covers the button for a moment. To show it higher, set
`marginBottom` for every message:

```tsx
<UIProvider
  snackbarConfig={{ styles: { container: { marginBottom: 72 } } }}
>
```
