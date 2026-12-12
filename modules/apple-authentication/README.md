# @crosstive/apple-authentication

Sign in with Apple, implemented in Swift.

**Works on:** iOS, Apple TV.

```ts
import { AppleAuthentication } from "@crosstive/apple-authentication";

const credential = await AppleAuthentication.signIn();
if (credential) {
  await signInOnServer(credential.identityToken);
} // null: the user closed the sheet
```

## Install

```bash
npx crosstive add apple-authentication
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/apple-authentication). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/apple-authentication/generated/reference.md),
which is generated from the module's Rust spec.
