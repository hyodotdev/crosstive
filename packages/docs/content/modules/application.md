---
title: Application
description: The identifier, version, and build of the installed app, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api application
---

```bash
npx crosstive add application
```

```ts
import { Application } from "@crosstive/application";

Application.id(); // "dev.example.myapp"
Application.version(); // "1.2.0"
Application.build(); // "42"
```

## Setup

Nothing.

## Platform notes

- **`build` is text** on every platform: `CFBundleVersion` on iOS and the
  version code on Android.
- **On the web** the values are the ones `crosstive.json` gave the iOS app when
  the page was built: `ios.bundleIdentifier`, `version`, and `ios.buildNumber`.
