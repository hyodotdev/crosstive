---
title: Menu
description: A short list of actions that opens beside the element it belongs to.
generated: ui Menu, props Menu
---

## Open and close it

The menu wraps the element it opens from. Set `visible` when that element is
pressed, and clear it in `onDismiss`, which is also called after an action.

The wrapper takes the element's place in the layout. Put a margin,
an alignment, or `flex` in `styles.anchor`, not on the element.

## Open it from a row of a list

A row fills the width, so the wrapper has to as well. An action may open a
dialog or a screen:

```tsx
import {
  Button,
  CustomPressable,
  Menu,
  Typography,
  useUI,
} from "@crosstive/ui";
import { useState } from "react";

function Row({ name, remove }: { name: string; remove: () => void }) {
  const { alertDialog } = useUI();
  const [open, setOpen] = useState(false);
  const ask = () =>
    alertDialog.open({
      title: `Delete ${name}?`,
      actions: [
        <Button
          key="cancel"
          text="Cancel"
          type="outlined"
          onPress={alertDialog.close}
        />,
        <Button
          key="delete"
          color="danger"
          text="Delete"
          onPress={() => {
            alertDialog.close();
            remove();
          }}
        />,
      ],
    });
  return (
    <Menu
      items={[{ text: "Delete", destructive: true, onPress: ask }]}
      onDismiss={() => setOpen(false)}
      styles={{ anchor: { alignSelf: "stretch" } }}
      visible={open}
    >
      <CustomPressable
        onLongPress={() => setOpen(true)}
        style={{ padding: 16 }}
      >
        <Typography.Body2>{name}</Typography.Body2>
      </CustomPressable>
    </Menu>
  );
}
```

## Menu or action sheet

A menu keeps the screen in sight and suits an iPad or the web. For actions that
belong to the whole screen on a phone, use an [action sheet](/ui/action-sheet).
