---
title: NaverLogin
description: Sign in with Naver through the Naver app or Naver's web page, implemented in Swift and Kotlin on Naver's SDK.
generated: api naver-login
---

```bash
npx crosstive add naver-login
```

```ts
import { NaverLogin } from "@crosstive/naver-login";

const token = await NaverLogin.signIn(); // null: the user closed the screen
if (token) {
  const { id, email } = await NaverLogin.profile();
  console.log(id, email, token.accessToken); // your server checks the token
}
```

## Setup

**1. Register the app** in [Naver Developers](https://developers.naver.com/apps),
under Application > API settings for Naver Login. The module uses Naver's SDK 6,
which signs in without a client secret, so add these two environments, not the
older iOS and Android ones:

| Environment                   | Register                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| iOS (SDK v6.0.0 or later)     | The app's bundle identifier                                                           |
| Android (SDK v6.0.0 or later) | The package name, and the SHA-256 fingerprint of every certificate that signs the app |

`keytool -list -v -keystore <keystore>` prints a fingerprint. Register the
debug keystore's for development and, for an app Google Play signs, the app
signing key's from the Play Console.

**2. Put the client ID in `crosstive.json`** and build the app again:

```json
{
  "ios": { "infoPlist": { "NidClientID": "<your client ID>" } },
  "android": { "values": { "naver_client_id": "<your client ID>" } }
}
```

The build adds the rest: the URL scheme `nidlogin.<bundle identifier>` that the
Naver app returns to, the schemes iOS needs to find the Naver app, and on
Android the SDK's own return address. The Naver app shows the app's display
name on its sign-in screen.

## What you get

`signIn` returns an access token that lasts one hour and, when the Naver
application uses OpenID Connect, an ID token; otherwise `idToken` is `null`.
Send the ID token to your server and verify its signature there; the module
does not.

- **There is no refresh token.** Naver's SDK 6 issues none. When
  `accessTokenExpiresAt` has passed, `profile` and `unlink` fail with `not-signed-in`, and
  `signIn` opens Naver again. A server that needs Naver's API for longer keeps
  its own session after the first sign-in.
- **`profile` holds what the user agreed to share**, out of the items you
  selected in Naver Developers. Anything else is `null`.

## Signing out

`signOut` deletes the token on the device. `unlink` first revokes it at Naver,
so the user agrees to everything again next time; it needs a token that has not
expired, so call it within the hour after `signIn`.

After either, the next sign-in on Naver's web page asks for the ID and
password again, so a different person can sign in. Naver's page would
otherwise continue as the last account.

## A sign-in button

The whole flow: sign in, send the token to your server, and tell a closed
screen from a failure.

```tsx
import { NaverLogin, NaverLoginError } from "@crosstive/naver-login";
import { Alert, Button, Platform } from "react-native";

export function NaverButton() {
  const signIn = async () => {
    try {
      const token = await NaverLogin.signIn();
      if (!token) return; // the user closed the screen
      const response = await fetch("https://example.com/auth/naver", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The server verifies the ID token, or calls Naver with the access token.
        body: JSON.stringify({
          idToken: token.idToken,
          accessToken: token.accessToken,
        }),
      });
      if (!response.ok) Alert.alert("Could not sign in", "Try again later.");
    } catch (error) {
      if (error instanceof NaverLoginError && error.code === "busy") return; // a sign-in is already open
      console.warn(error);
      Alert.alert("Could not sign in", "Check your connection and try again.");
    }
  };
  if (Platform.OS === "web" || Platform.isTV) return null;
  return <Button title="Sign in with NAVER" onPress={signIn} />;
}
```

The plain button is a stand-in. Naver's
[button guide](https://developers.naver.com/docs/login/bi/bi.md) says how yours
has to look and has the picture files: a white N and a white label on
Naver's green.

The server has one hour to use the access token. Create your own session from
it there, because Naver gives the app nothing that outlives it.

Call `unlink` when a user deletes their account in your app, right after a
fresh `signIn` if the hour has passed.

## Platform notes

- **With the Naver app installed** the sign-in opens there. Without it, iOS
  shows Naver's page in the system's sign-in sheet and Android in a browser
  tab.
- **A user who leaves the Naver app** without finishing gets `null`, as if they
  had closed the screen. From iOS 27 Naver's SDK alone checks whether its app
  is installed, so leaving this app while Naver's page is open and coming back
  also gives `null`.
- **Before the app is reviewed by Naver**, only the accounts listed as members
  in Naver Developers can sign in.
- **`busy`** means the app is not on screen or a sign-in is already open.
- **Android below 5.0 and iOS below 15** are not supported by Naver's SDK.
- **On the web and Apple TV** every call rejects with `unavailable`.
