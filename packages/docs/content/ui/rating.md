---
title: Rating
description: Five icons to give a score from 1 to 5, in halves or in whole steps.
generated: ui Rating, props Rating
---

## Show a score

With `disabled` the icons only show the score. They are dimmed then.

`initialRating` is read once. To show another score later, give the component a
new `key`.

```tsx
<Rating key={review.id} initialRating={review.score} disabled />
```
