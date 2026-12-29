---
title: AppleAuthentication
description: Sign in with Apple, with Apple's sheet and button on iOS and Apple TV and Apple's page in the browser on Android.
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
      console.log(credential?.idToken);
    } catch (error) {
      // Such as a device without an Apple account.
      Alert.alert("Could not sign in", String(error));
    }
  };
  return <AppleButton style={{ height: 48 }} onPressed={signIn} />;
}
```

## Setup

### iOS and Apple TV

They require the `com.apple.developer.applesignin` entitlement with the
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

### Android

Apple has no sign-in sheet for Android, so `signIn` opens Apple's page in the
browser. Apple sends its answer to a server, never to an app, so you need one
address on yours that passes the answer on:

1. In the Apple developer account, under
   [Identifiers](https://developer.apple.com/account/resources/identifiers/list/serviceId),
   add a **Services ID**, such as `com.example.app.signin`.
2. Turn on **Sign in with Apple** for it and press **Configure**. Choose your iOS
   app as the primary App ID, so a person has the same `id` in both apps. Enter
   your domain, and as the return URL an `https://` address on it, such as
   `https://example.com/auth/apple/return`. Apple takes no `localhost` and no IP
   address.
3. Answer at that address. Apple posts a form, and the server sends the browser
   to the app with the same fields:

   ```ts
   // POST https://example.com/auth/apple/return
   export async function POST(request: Request): Promise<Response> {
     const answer = new URLSearchParams(await request.text());
     return new Response(null, {
       status: 303,
       headers: { Location: `myapp://apple?${answer}` },
     });
   }
   ```

   Write the app's URL into the server. Never take it from the request, which
   anyone can send.

4. Add the scheme of that URL to `crosstive.json` and build the app again. Use one
   only your app uses:

   ```json
   {
     "scheme": ["myapp"]
   }
   ```

Then pass the three names. iOS ignores them, so one call serves both:

```ts
import { AppleAuthentication } from "@crosstive/apple-authentication";

const credential = await AppleAuthentication.signIn({
  android: {
    servicesId: "com.example.app.signin",
    returnUrl: "https://example.com/auth/apple/return",
    appUrl: "myapp://apple",
  },
});
// null: the user closed the page or pressed Cancel
```

On your server:

- **Accept both audiences.** The `aud` of the token is the Services ID on Android
  and the bundle identifier on iOS.
- **Exchange `authorizationCode` with the same names**: the Services ID as
  `client_id`, and the return URL as `redirect_uri`. The code works once, for
  five minutes.
- **Check the nonce.** Send one with [every sign-in](#with-a-nonce). The module
  opens Apple's page in a browser that hands the answer to your app alone, such as
  Chrome 137 or later. On a device without such a browser, another app that claims
  your scheme could receive the answer; without the text behind the nonce, your
  server does not accept that token.

## The button

Apple reviews how the button looks. `AppleButton` is the one the system draws,
in the language of the device, so it always follows
[Apple's rules](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple).
Android has no such button, and `AppleButton` draws nothing there: draw your own
by the same rules. Its size comes from `style`: at least 140 points wide and 30 high, and no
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
      const { idToken, givenName, familyName, email } = credential;
      const response = await fetch("https://example.com/auth/apple", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken, givenName, familyName, email }),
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
- **Verify `idToken` on a server.** The app alone cannot tell whether it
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
  return credential && { token: credential.idToken, nonce };
}
```

## Still signed in?

The user can take the access away in the settings of their Apple account. Ask when
the app starts, with the `id` you kept from the credential:

```ts
import { AppleAuthentication } from "@crosstive/apple-authentication";
import { Platform } from "react-native";

export async function stillSignedIn(id: string): Promise<boolean> {
  if (Platform.OS !== "ios") return true; // Apple answers only on its devices
  try {
    // "revoked", "not-found", or "transferred": sign the user out of your app.
    return (await AppleAuthentication.credentialState(id)) === "authorized";
  } catch {
    return true; // Apple did not answer; ask again at the next start.
  }
}
```

## Errors

A failed call rejects with an `AppleAuthenticationError`.

| `code`           | When                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `busy`           | A sign-in is already open, or the app is not on screen                                                                                       |
| `not-configured` | On Android, `crosstive.json` lacks the `scheme` of `appUrl`; `message` names it                                                              |
| `invalid-input`  | On Android, `android` is missing or one of its values cannot work; `message` names it                                                        |
| `unavailable`    | On Android, the device has no browser that can show Apple's page                                                                             |
| `failed`         | Apple reported a failure, such as a device without an Apple account, or the server passed on an answer that does not fit; `message` names it |

## Platform notes

- **On a device without an Apple account** iOS asks the user to sign in to one in
  Settings, and `signIn` rejects with `failed`. An app without the entitlement
  gets the same code; the message names both.
- **On Android** a Services ID or return URL that Apple does not know shows
  Apple's error page, which tells the app nothing: `signIn` returns `null` once
  the user closes it. `credentialState` rejects with a `CrosstiveError` whose code
  is `unavailable`.
- **On the web** `AppleButton` is an empty view, and every member rejects with a
  `CrosstiveError` whose code is `unavailable`.
