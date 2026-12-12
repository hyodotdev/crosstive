---
title: Haptics
description: Short taps and vibration patterns, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api haptics
---

```bash
npx crosstive add haptics
```

```ts
import { Haptics } from "@crosstive/haptics";

Haptics.impact("light"); // a button went down
Haptics.selection(); // another tab or value is selected
Haptics.notification("success"); // a task ended well
```

## Setup

Nothing. The Android permission to vibrate is added for you, and the user is
not asked for it.

## Platform notes

- **iOS** plays Apple's feedback patterns, and nothing while the user has
  turned system haptics off. The simulator plays nothing.
- **Android** has no system patterns that match, so the module plays short
  vibrations of different lengths and strengths.
- **On the web** Chrome on Android vibrates, after the user's first tap. Safari
  and desktop browsers play nothing.
- **Apple TV** has nothing that vibrates, so a call does nothing.
