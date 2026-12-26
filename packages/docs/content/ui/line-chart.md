---
title: LineChart
description: A line over time, with points to press.
generated: ui LineChart, props LineChart
---

## Select a point

The chart does not keep a selection. Store the `key` of the point that
`onSelect` reports and pass it back as `selectedKey`.

## Format the values

`formatValue` is used for the box above a point and by a screen reader.

```tsx
<LineChart data={sales} formatValue={(value) => `$${value.toFixed(2)}`} />
```
