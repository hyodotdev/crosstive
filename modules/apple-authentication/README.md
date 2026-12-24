# @crosstive/apple-authentication

Sign in with Apple and Apple's own button, implemented in Swift.

**Works on:** iOS, Apple TV.

```tsx
import {
  AppleAuthentication,
  AppleButton,
} from "@crosstive/apple-authentication";

export function SignIn() {
  const signIn = async () => {
    const credential = await AppleAuthentication.signIn();
    // null: the user closed the sheet. Your server checks the token.
    console.log(credential?.identityToken);
  };
  return <AppleButton style={{ height: 48 }} onPressed={signIn} />;
}
```

## Install

```bash
npx crosstive add apple-authentication
npm install
```

Set the entitlement `com.apple.developer.applesignin` to `["Default"]` under
`ios.entitlements` in `crosstive.json`, and turn on Sign in with Apple for the
app's identifier in the Apple developer account.

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/apple-authentication). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/apple-authentication/generated/reference.md),
which is generated from the module's Rust spec.
