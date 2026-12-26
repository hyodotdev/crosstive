---
title: RadioGroup
description: A titled list of options where one is chosen.
generated: ui RadioGroup, props RadioGroup
---

## Show other words than the values

`data` holds the values you store. `labels` holds the text of each one, in the
same order. Without `labels` the circles have no text.

```tsx
<RadioGroup
  title="Repeat"
  data={["day", "week"]}
  labels={["Every day", "Every week"]}
  selectedValue={repeat}
  selectValue={setRepeat}
/>
```

For more than about seven options, use a [select](/ui/select).
