---
title: Accordion
description: A list of titles that open to show what is below them.
generated: ui Accordion, props Accordion
---

## Let your state decide

By default the accordion remembers what is open. `defaultExpandedIndexes` says
what is open at first.

To allow one open section at a time, keep the state yourself:

```tsx
const [open, setOpen] = useState<number[]>([]);

<Accordion
  data={questions}
  expandedIndexes={open}
  onExpandedChange={(index, expanded) => setOpen(expanded ? [index] : [])}
/>;
```

## Draw the rows yourself

Titles and entries that are not strings need `renderTitle` and `renderItem`.
`renderHeader` replaces the whole title row, for a header with buttons of its
own.
