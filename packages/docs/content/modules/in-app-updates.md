---
title: InAppUpdates
description: Updates from Google Play while the app is in use, implemented in Kotlin.
generated: api in-app-updates
---

```bash
npx crosstive add in-app-updates
```

```ts
import { InAppUpdates, InAppUpdatesError } from "@crosstive/in-app-updates";
import { Platform } from "react-native";

export async function updateIfUrgent(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    const update = await InAppUpdates.check(); // null when up to date
    if (update?.immediateAllowed && update.priority >= 4) {
      await InAppUpdates.start("immediate");
    }
  } catch (error) {
    // Always so in a development build, which Google Play did not install.
    if (!(error instanceof InAppUpdatesError)) throw error;
    console.warn("No update check:", error.message);
  }
}
```

## Setup

Nothing. Set an update's priority when you publish it with the Google Play
Developer API; otherwise it is `0`.

## Updating in the background

A flexible update downloads while the app stays in use. Installing it restarts
the app, so choose the moment:

```tsx
import { InAppUpdates } from "@crosstive/in-app-updates";
import { useEffect, useState } from "react";
import { Button, Platform } from "react-native";

export function UpdateButton() {
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = InAppUpdates.onProgressed(({ state }) =>
      setIsReady(state === "downloaded"),
    );
    const start = async () => {
      const update = await InAppUpdates.check();
      if (update?.state === "downloaded") setIsReady(true);
      else if (update?.flexibleAllowed) await InAppUpdates.start("flexible");
    };
    start().catch((error) => console.warn("No update", error));
    return () => subscription.remove();
  }, []);

  if (!isReady) return null;
  return (
    <Button
      title="Restart to update"
      onPress={() => InAppUpdates.install().catch(console.warn)}
    />
  );
}
```

An update can finish downloading after the app was closed. `check` then
returns it with the state `downloaded`, ready to install. The state
`interrupted` means an immediate update did not finish: start it again.

`onProgressed` runs while the update downloads, with the `bytes` so far and the `total`, and
once more with the `state` it ends with: `downloaded`, `cancelled`, or `failed`.

## Platform notes

- **Only an app installed from Google Play can check.** In a development
  build `check` fails with `failed` or returns `null`.
- **Other platforms have no such API:** every call rejects with `unavailable`,
  and `onProgressed` never fires.
