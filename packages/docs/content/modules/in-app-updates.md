---
title: InAppUpdates
description: Updates from Google Play while the app is in use, implemented in Kotlin.
generated: api in-app-updates
---

```bash
npx crosstive add in-app-updates
```

```ts
import { InAppUpdates } from "@crosstive/in-app-updates";

const update = await InAppUpdates.check(); // null when up to date
if (update?.immediateAllowed && update.priority >= 4) {
  await InAppUpdates.start("immediate");
}
```

## Setup

Nothing. Set an update's priority when you publish it with the Google Play
Developer API; otherwise it is `0`.

## Updating in the background

A flexible update downloads while the app stays in use. Installing it restarts
the app, so choose the moment:

```ts
const subscription = InAppUpdates.onProgress((progress) => {
  if (progress === "downloaded") offerRestart(() => InAppUpdates.install());
});
await InAppUpdates.start("flexible");
```

An update can finish downloading after the app was closed. `check` then
returns it with the state `downloaded`, ready to install. The state
`interrupted` means an immediate update did not finish: start it again.

## Platform notes

- **Only an app installed from Google Play can check.** In a development
  build `check` fails with `failed` or returns `null`.
- **Other platforms have no such API:** every call rejects with `unavailable`,
  and `onProgress` never fires.
