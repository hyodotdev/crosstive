---
title: BottomSheet
description: A panel that slides up from the bottom, over the screen it belongs to.
generated: ui BottomSheet, props BottomSheet
---

## Open and close it

Keep `visible` in state and set it to `false` in `onDismiss`. That is called for
a press outside, a drag down on the handle, Escape, and the Android back
button. With `dismissible={false}` only your own button closes the sheet.

## Fill it

The sheet is as tall as its content, up to 90% of the window, and stays above
the keyboard. It does not scroll: put a long list in a `ScrollView` or a
`FlatList`.

A sheet that is a page of the app, with its own address, is better a
[screen in a sheet](/guides/navigation#open-a-screen-in-a-sheet).
