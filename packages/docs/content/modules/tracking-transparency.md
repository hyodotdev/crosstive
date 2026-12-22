---
title: TrackingTransparency
description: Apple's permission to track the user across other companies' apps, implemented in Swift.
generated: api tracking-transparency
---

```bash
npx crosstive add tracking-transparency
```

```ts
import { TrackingTransparency } from "@crosstive/tracking-transparency";

// null where no such permission exists: Android and the web.
const asked = TrackingTransparency.status() !== null;
const personalized =
  !asked || (await TrackingTransparency.request()) === "granted";
```

## Setup

**iOS and Apple TV** require a text that tells the user why. Set it in
`crosstive.json` and build the app again; the build stops until it is there:

```json
{
  "ios": {
    "infoPlist": {
      "NSUserTrackingUsageDescription": "Show ads that fit your interests."
    }
  }
}
```

## Platform notes

- **iOS asks once.** Later calls of `request` return the answer. The user
  changes it in Settings.
- **The app must be active** for the prompt to show. Asked too early, `request`
  returns `undetermined`, and the app can ask again.
- **On Android and the web** `status` returns `null`, and `request` rejects with
  `unavailable`.
