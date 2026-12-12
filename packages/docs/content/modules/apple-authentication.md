---
title: AppleAuthentication
description: Sign in with Apple, implemented in Swift.
generated: api apple-authentication
---

```bash
npx crosstive add apple-authentication
```

```ts
import { AppleAuthentication } from "@crosstive/apple-authentication";

const credential = await AppleAuthentication.signIn();
if (credential) {
  await signInOnServer(credential.identityToken);
} // null: the user closed the sheet
```

## Setup

**iOS and Apple TV** require the `com.apple.developer.applesignin` entitlement with the
value `["Default"]`, and Sign in with Apple turned on for the app's identifier
in the Apple developer account.

## Platform notes

- **The name and email come once**, the first time the user signs in to the
  app. Store them then.
- **Verify `identityToken` on a server.** The app alone cannot tell whether it
  is real.
- **On Android and the web** `signIn` rejects with `unavailable`. Apple offers a web page
  for other platforms.
