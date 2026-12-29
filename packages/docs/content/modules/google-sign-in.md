---
title: GoogleSignIn
description: Sign in with Google, implemented in Swift without Google's SDK and in Kotlin with Android's Credential Manager.
generated: api google-sign-in
---

```bash
npx crosstive add google-sign-in
```

```ts
import { GoogleSignIn } from "@crosstive/google-sign-in";

const user = await GoogleSignIn.signIn(); // null: the user closed Google's screen
console.log(user?.email, user?.idToken); // your server checks the token
```

## Setup

Create three OAuth client IDs in one project of the
[Google Cloud console](https://console.cloud.google.com/auth/clients), under
**Google Auth Platform > Clients**:

| Client type     | What to enter                                                             | Where its ID goes                                                           |
| --------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| iOS             | The app's bundle identifier                                               | `ios.infoPlist.GIDClientID`                                                 |
| Web application | Nothing; it needs no origin or redirect URI                               | `ios.infoPlist.GIDServerClientID` and `android.values.google_web_client_id` |
| Android         | The app's package name and the SHA-1 of the certificate it is signed with | Nowhere; Google matches the installed app to it                             |

```json
{
  "ios": {
    "infoPlist": {
      "GIDClientID": "<ios client id>.apps.googleusercontent.com",
      "GIDServerClientID": "<web client id>.apps.googleusercontent.com"
    }
  },
  "android": {
    "values": {
      "google_web_client_id": "<web client id>.apps.googleusercontent.com"
    }
  }
}
```

Then build the app again.

- **Android needs one Android client per signing certificate**: the debug
  keystore, your upload key, and the app signing key Google Play shows under
  **App integrity**. Print a keystore's SHA-1 with
  `keytool -list -v -keystore <keystore> -alias <alias>`.
- **`GIDServerClientID` is optional.** Without it the iOS ID token is issued
  for the iOS client, so the server must accept two audiences.
- **A build without a client ID fails**, with `ANDROID_VALUE_MISSING` for
  `google_web_client_id` and `IOS_INFO_PLIST_KEY_MISSING` for `GIDClientID`.
  Android accepts empty text: that app builds, and `signIn` rejects with
  `not-configured`.

## What you get

`idToken` is a JWT signed by Google. Send it to your server and verify it
there: the signature, `aud` equal to the web client ID, and `nonce` equal to the
one you passed. The app reads `id` and `email` from the token without verifying
it, so do not trust them on the server.

`null` means the user closed Google's screen or refused.

## A sign-in button

The whole flow: make a nonce, sign in, send the token to your server, and tell
a closed screen from a failure.

This example also uses [Crypto](/modules/crypto).

```bash
npx crosstive add crypto
```

```tsx
import { Crypto } from "@crosstive/crypto";
import { GoogleSignIn, GoogleSignInError } from "@crosstive/google-sign-in";
import { Alert, Button, Platform } from "react-native";

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export function GoogleButton() {
  const signIn = async () => {
    // The server checks that the token carries the nonce it was asked with.
    const nonce = hex(Crypto.randomBytes(16));
    try {
      const user = await GoogleSignIn.signIn({ nonce });
      if (!user) return; // the user closed Google's screen
      const response = await fetch("https://example.com/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: user.idToken, nonce }),
      });
      if (!response.ok) Alert.alert("Could not sign in", "Try again later.");
    } catch (error) {
      if (error instanceof GoogleSignInError && error.code === "busy") return; // a sign-in is already open
      console.warn(error);
      Alert.alert("Could not sign in", "Check your connection and try again.");
    }
  };
  if (Platform.OS === "web" || Platform.isTV) return null;
  return <Button title="Continue with Google" onPress={signIn} />;
}
```

The plain button is a stand-in. Google's
[branding guidelines](https://developers.google.com/identity/branding-guidelines)
say how yours has to look: "Sign in", "Sign up", or "Continue with Google", beside
the G in its own four colors, on white (`#FFFFFF`, outline `#747775`, text
`#1F1F1F`) or black (`#131314`, outline `#8E918F`, text `#E3E3E3`).

To sign out, end the session on your server and call
`await GoogleSignIn.signOut()`, so the next `signIn` on Android asks which
account to use.

## When the user deletes their account

`unlink` takes back what the user allowed your app, and signs out. Google then
asks for permission again at the next sign-in. Both stores ask an app with
accounts to let people delete theirs, and this is Google's part of it.

```ts
import { GoogleSignIn, GoogleSignInError } from "@crosstive/google-sign-in";

async function forgetGoogle() {
  try {
    await GoogleSignIn.unlink();
  } catch (error) {
    // Nobody signed in with Google on this device, so there is nothing to undo.
    if (error instanceof GoogleSignInError && error.code === "not-signed-in")
      return;
    throw error;
  }
}
```

It is about the account that signed in last **on this device**, since the
version of the app that has `unlink`. For a user who signed in elsewhere it
fails with `not-signed-in`, and they can remove the app under
[their Google Account's connections](https://myaccount.google.com/connections).

## Platform notes

- **iOS opens Google's web page in the system's sign-in sheet**, after an alert
  that asks whether the app may use `google.com` to sign in. The sheet shares
  Safari's Google session, so a user signed in there only picks the account.
- **Android shows the Credential Manager sheet**, where the user picks an
  account on the device or adds one.
- **`signOut` on Android** clears what Credential Manager remembers for the
  app. **On iOS** every `signIn` already asks Google for the account chooser, so
  there is only the token for `unlink` to forget. Neither signs the user out of
  Google or takes back the app's access; `unlink` does the latter.
- **What `unlink` needs is kept on the device**: Google's refresh token in the
  Keychain on iOS, and the account's email address in the app's own storage on
  Android.
- **A wrong package name or SHA-1 on Android** often looks like a closed
  sheet: `signIn` resolves `null` right after the user picks an account, or
  rejects with `failed` and a message that the developer console is not set up
  correctly.
- **`signIn` reports `network` on iOS only**, when the token request fails. With
  no connection before that, Google's page shows its own error and the user
  closes it. Android reports a connection failure as `failed`. `unlink` reports
  `network` on both.
- **`unavailable` on Android** means the device has no Google Play services,
  or no Google account can be used.
- **A second `signIn`** while one is open, or one while the app is in the
  background, fails with `busy`.
- **On Apple TV and the web** every member rejects with `unavailable`.
