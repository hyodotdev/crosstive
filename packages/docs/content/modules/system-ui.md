---
title: SystemUi
description: The color the system draws behind the app, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api system-ui
---

```bash
npx crosstive add system-ui
```

```ts
import { SystemUi } from "@crosstive/system-ui";

SystemUi.setBackgroundColor("#212121");
```

## Setup

Nothing.

## When it shows

The color is behind the app's first view. It shows while the keyboard moves,
the device rotates, or one screen slides over another. Set it again when the
app changes its theme. In a browser it is the color behind the page, which shows
where the user scrolls past its end. It takes `#RRGGBB`; anything else fails with
`invalid-color`.
