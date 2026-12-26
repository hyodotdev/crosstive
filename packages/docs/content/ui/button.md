---
title: Button
description: A pressable label in three types and eight colors, with a loading state, icons at both ends, and optional haptic feedback.
generated: ui Button, props Button
---

## Choose how much it stands out

One button on a screen matters most. Make that one `solid`, the ones beside it
`outlined`, and the ones that may be missed `text`. A `text` button is as wide
as its label and keeps to the start of its row; `alignSelf` in `style` moves it.

```tsx
<Button text="Save" onPress={save} />
<Button type="outlined" text="Discard" onPress={discard} />
<Button type="text" text="Learn more" style={{ alignSelf: "center" }} onPress={open} />
```

## Open another screen

Put it in a [`Link`](/guides/navigation#move-between-screens) with `asChild`. In a
browser the button is then a real link, which can open in a new tab. An
[icon button](/ui/icon-button) and a [card](/ui/card) work the same.

```tsx
import { Link } from "@crosstive/router";

<Link href="/items/42" asChild>
  <Button text="Open" />
</Link>;
```

## Show that it is working

`loading` puts a spinner in place of the label and stops presses. The button
keeps its size, so nothing around it moves.

## Add an icon

An icon in `startElement` or `endElement` takes the color of the label. For an
icon with no label, use an [icon button](/ui/icon-button).

```tsx
<Button
  startElement={<Icon name="Plus" size={16} />}
  text="Add a task"
  onPress={add}
/>
```
