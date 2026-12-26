---
title: Badge
description: A small count, a word, or a dot, alone or pinned to the corner of another element.
generated: ui Badge, props Badge
---

## Pin it to something

Wrap the element. The badge sits at its top corner.

```tsx
<Badge text={3} accessibilityLabel="3 unread messages">
  <Icon name="Bell" />
</Badge>
```

A count of `0` hides the badge, and a number above `max` shows as `99+`. Without
`text` the badge is a dot, which needs an `accessibilityLabel` to be announced.
