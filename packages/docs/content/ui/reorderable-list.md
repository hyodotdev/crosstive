---
title: ReorderableList
description: A list whose rows people drag into another order by a handle.
generated: ui ReorderableList, props ReorderableList
---

## Give the new order back

`onReorder` gets the whole list in its new order. Set it as `data` at once, then
save it. If saving fails, set the old order again.

## Place the handle

`renderItem` receives `dragHandle`. Put it in the row. Only the handle starts a
drag, so the other controls of the row keep working. A screen reader and the
keyboard move a row one place at a time with the same handle.

The list scrolls by itself. Give it a parent with a height, such as `flex: 1`,
and do not put it in a scroll view.
