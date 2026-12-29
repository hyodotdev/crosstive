---
title: FirebaseRemoteConfig
description: Values that you change in the Firebase console, such as a text, a limit, or whether a feature is on, without a new version of the app. Implemented in Swift and Kotlin on Firebase's SDK and configured from crosstive.json without Google's config files.
generated: api firebase-remote-config
---

```bash
npx crosstive add firebase-remote-config
```

```ts
import { FirebaseRemoteConfig } from "@crosstive/firebase-remote-config";

// When the app starts. It uses the values of the last time meanwhile.
FirebaseRemoteConfig.refresh().catch(console.warn);

// Anywhere else, at once. `??` holds the value that counts without Firebase.
export const greeting = () =>
  FirebaseRemoteConfig.text("greeting") ?? "Welcome!";
export const isCheckoutOn = () =>
  FirebaseRemoteConfig.boolean("new_checkout") ?? false;
export const maxPhotos = () => FirebaseRemoteConfig.number("max_photos") ?? 10;
```

Reading a value never waits and never fails: it is the one the app got last, also
without a network. It is `null` when the app got none yet, when the parameter does not
exist, or when it is set to **Use in-app default**, so `??` covers every case. `number`
reads numbers such as `10`, `-2.5`, and `1e3`, and is `null` for any other text.

Everyone who has the app can read the values. Do not put a key or a secret in them.

## Setup

**1. `crosstive.json`** names your Firebase project, with the same keys as
[FirebaseAnalytics](/modules/firebase-analytics#setup), whose page tells where to copy
them from:

```json
{
  "ios": {
    "infoPlist": {
      "FirebaseAppID": "1:<project number>:ios:<app hash>",
      "FirebaseAPIKey": "<ios api key>",
      "FirebaseProjectID": "<project id>",
      "FirebaseSenderID": "<project number>"
    }
  },
  "android": {
    "values": {
      "google_app_id": "1:<project number>:android:<app hash>",
      "google_api_key": "<android api key>",
      "project_id": "<project id>"
    }
  }
}
```

**2. Firebase console.** Open **Remote Config**, add a parameter such as `greeting`, and
**publish** the changes. Values can differ by platform, version, country, or a share of
your users. Conditions on user properties and A/B tests also need
[FirebaseAnalytics](/modules/firebase-analytics).

**3. Build the app again.** Without the keys, every getter gives `null`, `all` gives
`{}`, and the other members reject with `not-configured`.

## When new values count

`refresh` asks Firebase and uses the answer at once, so a text can change while someone
reads it. Two ways avoid that:

- **At the next start:** call `fetch` now and `activate` when the app starts.
- **When it fits:** `fetch` first, and `activate` at a moment that you choose, such as
  when the user comes back to the first screen.

```ts
import { FirebaseRemoteConfig } from "@crosstive/firebase-remote-config";

/** Call it before the first screen shows. It needs no network. */
export async function activateLastConfig() {
  // Without values the app starts too.
  await FirebaseRemoteConfig.activate().catch(console.warn);
  // For the next start.
  FirebaseRemoteConfig.fetch().catch(console.warn);
}
```

Both ask Firebase only when the values are **older than 12 hours**. Pass another age in
milliseconds if you need it: `refresh(60 * 60 * 1000)` asks after an hour. Use `0` only
while you develop; Firebase refuses an app that asks too often with `rate-limited`, and
`retryAt` tells until when.

## Follow changes while the app runs

`onUpdated` tells within seconds that you published something, such as to turn off a
feature that fails:

```tsx
import { FirebaseRemoteConfig } from "@crosstive/firebase-remote-config";
import { useEffect, useState } from "react";

export function useFeature(key: string) {
  const [isOn, setOn] = useState(FirebaseRemoteConfig.boolean(key) ?? false);
  useEffect(() => {
    setOn(FirebaseRemoteConfig.boolean(key) ?? false);
    const listener = FirebaseRemoteConfig.onUpdated(async ({ keys }) => {
      if (!keys.includes(key)) return;
      await FirebaseRemoteConfig.activate();
      setOn(FirebaseRemoteConfig.boolean(key) ?? false);
    });
    return () => listener.remove();
  }, [key]);
  return isOn;
}
```

Call `refresh()` before the component mounts: the hook does not see values that
`refresh` brings later.

The app holds a connection to Firebase while anyone listens and it is on the screen. It
needs the **Firebase Remote Config Realtime API**, which new projects have on.

## Values of the type JSON

`text` gives them as they are:

```ts
import { FirebaseRemoteConfig } from "@crosstive/firebase-remote-config";

type Banner = { title: string; url: string };

export function banner(): Banner | null {
  const text = FirebaseRemoteConfig.text("banner");
  return text === null ? null : (JSON.parse(text) as Banner);
}
```

The console refuses JSON that is not valid, so `JSON.parse` does not fail on a parameter
of that type.
