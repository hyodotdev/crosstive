---
title: PageIndicator
description: Dots that follow a pager while a finger moves it.
generated: ui PageIndicator, props PageIndicator
---

## Drive it from a scroll view

`progress` is a shared value of Reanimated: 0 on the first page, 1 on the second,
and 0.5 halfway. Set it while the pager scrolls, and set `currentIndex` when it
stops.
