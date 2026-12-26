---
title: ActionSheet
description: A list of actions from the bottom of the screen: the system sheet on iOS, and a sheet in the colors of your theme on Android and the web.
generated: ui ActionSheet, props ActionSheet
---

## Open it from anywhere

`useUI` gives `actionSheet` to every component inside `UIProvider`, so there is
nothing to render. Each item has its own `onPress`; there are no indexes to
compare. `onCancel` runs when the sheet closes without a choice.

Mark an action that deletes something as `destructive`. It is drawn in red.
