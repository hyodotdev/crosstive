---
title: AlertDialog
description: A dialog that interrupts to ask one question, opened from any component with `useUI`.
generated: ui AlertDialog, props AlertDialog
---

## Close it

A button in `actions` does not close the dialog by itself. Call
`alertDialog.close()` in its `onPress`, before or after the work.

A press outside, the Android back button, and Escape close it too. For a
question that needs an answer, set `closeOnTouchOutside` and `showCloseButton`
to `false`.

## Put your own content in it

`renderBody` draws a form or a list in place of the text, and
`renderActions` draws the buttons. Both receive `close`.

```tsx
const { alertDialog } = useUI();

alertDialog.open({
  title: "Rename the album",
  renderBody: () => <AlbumNameField />,
  renderActions: ({ close }) => [
    <Button key="cancel" type="outlined" text="Cancel" onPress={close} />,
    <Button key="save" text="Save" onPress={close} />,
  ],
});
```
