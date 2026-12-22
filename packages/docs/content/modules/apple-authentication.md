---
title: AppleAuthentication
description: Sign in with Apple and Apple's own button, implemented in Swift.
generated: api apple-authentication
---

```bash
npx crosstive add apple-authentication
```

```tsx
import {
  AppleAuthentication,
  AppleButton,
} from "@crosstive/apple-authentication";
import { Alert } from "react-native";

export function SignIn() {
  const signIn = async () => {
    try {
      const credential = await AppleAuthentication.signIn();
      // null: the user closed the sheet. Your server checks the token.
      console.log(credential?.identityToken);
    } catch (error) {
      // Such as a device without an Apple account.
      Alert.alert("Could not sign in", String(error));
    }
  };
  return <AppleButton style={{ height: 48 }} onPressed={signIn} />;
}
```

## Setup

**iOS and Apple TV** require the `com.apple.developer.applesignin` entitlement with the
value `["Default"]`, and Sign in with Apple turned on for the app's identifier
in the Apple developer account:

```json
{
  "ios": {
    "entitlements": { "com.apple.developer.applesignin": ["Default"] }
  }
}
```

Put this in `crosstive.json` and build the app again.

## The button

Apple reviews how the button looks. `AppleButton` is the one the system draws,
in the language of the device, so it always follows
[Apple's rules](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple).
Its size comes from `style`: at least 140 points wide and 30 high, and no
smaller than your other sign-in buttons.

- **`title`** is `sign-in` unless set, `continue`, or `sign-up`.
- **`color`** is `black`, `white`, or `white-outline`. Unless set it is black in
  the light appearance and white in the dark one.
- **`cornerRadius`** makes the corners match your other buttons. Apple TV keeps
  its own.

```tsx
import {
  AppleAuthentication,
  AppleAuthenticationError,
  AppleButton,
} from "@crosstive/apple-authentication";
import { Alert, Platform } from "react-native";

export function SignInWithApple() {
  const signInWithApple = async () => {
    try {
      const credential = await AppleAuthentication.signIn();
      if (!credential) return; // the user closed the sheet
      const { identityToken, givenName, familyName, email } = credential;
      const response = await fetch("https://example.com/auth/apple", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identityToken, givenName, familyName, email }),
      });
      if (!response.ok) Alert.alert("Could not sign in", "Try again later.");
    } catch (error) {
      if (error instanceof AppleAuthenticationError && error.code === "busy")
        return; // the sheet is already open
      console.warn(error);
      Alert.alert("Could not sign in", "Check your connection and try again.");
    }
  };
  if (Platform.OS !== "ios") return null;
  return (
    <AppleButton
      title="continue"
      cornerRadius={12}
      style={{ height: 48 }}
      onPressed={signInWithApple}
    />
  );
}
```

An iOS app that signs people in with Google, Kakao, Naver, or another such
service also has to offer a sign-in that keeps their data private, by
[App Review guideline 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services).
Sign in with Apple is one.

- **The name and email come once**, the first time the user signs in to the
  app. Store them then.
- **Verify `identityToken` on a server.** The app alone cannot tell whether it
  is real.

## With a nonce

Firebase, Supabase, and other servers want a nonce: random text that proves the
token was made for this sign-in. Apple gets its SHA-256, the server the text.

This example also uses [Crypto](/modules/crypto).

```bash
npx crosstive add crypto
```

```ts
import { AppleAuthentication } from "@crosstive/apple-authentication";
import { Crypto } from "@crosstive/crypto";

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export async function appleToken() {
  const nonce = hex(Crypto.randomBytes(16));
  const credential = await AppleAuthentication.signIn({
    nonce: hex(Crypto.digest("sha256", nonce)),
  });
  // Such as `signInWithIdToken({ provider: "apple", token, nonce })` of Supabase.
  return credential && { token: credential.identityToken, nonce };
}
```

## Still signed in?

The user can take the access away in the settings of their Apple account. Ask when
the app starts, with the `user` you kept from the credential:

```ts
import { AppleAuthentication } from "@crosstive/apple-authentication";
import { Platform } from "react-native";

export async function stillSignedIn(user: string): Promise<boolean> {
  if (Platform.OS !== "ios") return true; // Apple answers only on its devices
  try {
    // "revoked", "not-found", or "transferred": sign the user out of your app.
    return (await AppleAuthentication.credentialState(user)) === "authorized";
  } catch {
    return true; // Apple did not answer; ask again at the next start.
  }
}
```

## Errors

A failed call rejects with an `AppleAuthenticationError`.

| `code`   | When                                                                                    |
| -------- | --------------------------------------------------------------------------------------- |
| `busy`   | The sheet is already open, or the app is not on screen                                  |
| `failed` | Apple reported a failure, such as a device without an Apple account; `message` names it |

## Platform notes

- **On a device without an Apple account** iOS asks the user to sign in to one in
  Settings, and `signIn` rejects with `failed`. An app without the entitlement
  gets the same code; the message names both.
- **On Android and the web** `AppleButton` is an empty view and every member
  rejects with a `CrosstiveError` whose code is `unavailable`. Apple offers a web page for other platforms.
