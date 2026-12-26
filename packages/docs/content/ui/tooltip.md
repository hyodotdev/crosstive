---
title: Tooltip
description: A short label that appears when the pointer rests on a control, when it gains focus, or when it is held.
generated: ui Tooltip, props Tooltip
---

## Keep it an extra

People who tap quickly never see a tooltip. It can name an icon, but it must not
hold something that is needed to go on.

Holding the control shows the tooltip and does not press it, so a long press is
safe. The control still needs its own `accessibilityLabel`.

## Choose a side

`placement` is where the tooltip goes, also when something is in the way there.
For a control right below a header, use `placement="bottom"`.
