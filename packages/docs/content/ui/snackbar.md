---
title: Snackbar
description: A short message at the bottom of the screen that goes away by itself, opened from any component with `useUI`.
generated: ui Snackbar, props Snackbar
---

## Offer to undo

`actionText` puts a button in the message. Give people time to reach it.

```tsx
const { snackbar } = useUI();

snackbar.open({
  text: "Message deleted",
  actionText: "Undo",
  timer: 5000,
  onActionPress: restore,
});
```

A new message replaces the one on screen; they do not queue. A message opened
from a [modal screen](/guides/navigation#open-a-screen-in-a-sheet) is drawn above
it, and stays when that screen closes.

A [`BottomSheet`](/ui/bottom-sheet) is a window of its own on Android, and covers a
message. Close the sheet first, then open the message.

## Set the defaults once

`snackbarConfig` of `UIProvider` applies to every message. What `open` is given
wins.

```tsx
<UIProvider snackbarConfig={{ color: "light", timer: 4000 }}>
```
