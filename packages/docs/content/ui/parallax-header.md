---
title: ParallaxHeader
description: A tall header that shrinks to a bar while the list below it scrolls.
generated: ui ParallaxHeader, props ParallaxHeader
---

## Connect the list

`useParallaxHeader` returns `scrollOffset` for the header and `onScroll` for the
list. The list must be one of Reanimated's, such as `Animated.ScrollView` or
`Animated.FlatList`, with room at the top for the tall header.

`children` stay in place while the header shrinks. Put the buttons there.

Hide the header of the router on that screen:

```tsx
<Stack.Screen options={{ headerShown: false }} />
```
