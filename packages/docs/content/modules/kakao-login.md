---
title: KakaoLogin
description: Sign in with Kakao through KakaoTalk or Kakao's web page, implemented in Swift and Kotlin on Kakao's SDK.
generated: api kakao-login
---

```bash
npx crosstive add kakao-login
```

```ts
import { KakaoLogin } from "@crosstive/kakao-login";

const token = await KakaoLogin.signIn(); // null: the user closed the screen
if (token) {
  const profile = await KakaoLogin.profile();
  console.log(profile.id, token.accessToken); // your server checks the token
}
```

`signIn` opens KakaoTalk when it is installed and Kakao's web page otherwise.
JavaScript passes no key: the module reads it from `crosstive.json`.

## Setup

**1. Kakao Developers console.** Create an app and copy its **native app
key**. Under the app's platform keys register:

- iOS: the bundle ID.
- Android: the package name, and the key hash of every keystore that signs
  the app: debug, release, and Google Play's app signing key.

Turn on **Kakao Login**, and choose the consent items the app asks for. Turn
on **OpenID Connect** to receive `idToken`.

**2. `crosstive.json`.** Set the key once for each platform:

```json
{
  "ios": {
    "infoPlist": { "KAKAO_APP_KEY": "<your native app key>" }
  },
  "android": {
    "values": { "kakao_app_key": "<your native app key>" }
  }
}
```

Every build then registers the `kakao<key>` URL scheme on iOS and the
`kakao<key>://oauth` redirect on Android, and adds Kakao's Maven repository,
which holds the Android SDK. A build stops without the key, with
`IOS_INFO_PLIST_KEY_MISSING` or `ANDROID_VALUE_MISSING`. Android accepts
empty text for `kakao_app_key`: that app builds, and every call rejects with
`not-configured`.

## Signing in

```ts
const token = await KakaoLogin.signIn({
  nonce, // comes back inside idToken
  serviceTerms: ["service_20240101"],
  webOnly: true, // ask for the account on the web page
});
```

- `null` means the user closed the screen or refused to agree.
- The SDK stores the tokens on the device and refreshes the access token by
  itself. `profile`, `serviceTerms`, `shippingAddress`, `requestScopes`, and
  `unlink` reject with `not-signed-in` when no token is stored or the refresh
  token expired.
- Send `accessToken` or `idToken` to your server and verify it there. The app
  alone cannot tell whether a token is real.
- `requestScopes(["account_email"])` asks for consent items the user has not
  agreed to yet, on Kakao's web page.
- `signOut` deletes the tokens on the device. `unlink` also disconnects the
  account from the app.

## A sign-in button

The whole flow: sign in, send the token to your server, and tell a closed
screen from a failure.

This example also uses [Crypto](/modules/crypto).

```bash
npx crosstive add crypto
```

```tsx
import { Crypto } from "@crosstive/crypto";
import { KakaoLogin, KakaoLoginError } from "@crosstive/kakao-login";
import { Alert, Button, Platform } from "react-native";

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export function KakaoButton() {
  const signIn = async () => {
    // With OpenID Connect on, the ID token carries this nonce.
    const nonce = hex(Crypto.randomBytes(16));
    try {
      const token = await KakaoLogin.signIn({ nonce });
      if (!token) return; // the user closed the screen
      const response = await fetch("https://example.com/auth/kakao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken: token.idToken, // null while OpenID Connect is off
          accessToken: token.accessToken,
          nonce,
        }),
      });
      if (!response.ok) Alert.alert("Could not sign in", "Try again later.");
    } catch (error) {
      if (error instanceof KakaoLoginError && error.code === "busy") return; // a sign-in is already open
      console.warn(error);
      Alert.alert("Could not sign in", "Check your connection and try again.");
    }
  };
  if (Platform.OS === "web" || Platform.isTV) return null;
  return <Button title="Login with Kakao" onPress={signIn} />;
}
```

The plain button is a stand-in. Kakao's
[design guide](https://developers.kakao.com/docs/latest/en/kakaologin/design-guide)
says how yours has to look: "Login with Kakao" in 85% black,
beside the black speech bubble, on `#FEE500` with corners of 12. The KakaoTalk
icon must not take the bubble's place. The guide links to the picture files.

After sign-in, the same device answers without a screen:

```ts
const profile = await KakaoLogin.profile(); // { id, nickname, email, ... }
const address = await KakaoLogin.shippingAddress(); // null when none is saved

await KakaoLogin.signOut(); // forgets the tokens on this device
await KakaoLogin.unlink(); // also disconnects the account from the app
```

Call `unlink` when a user deletes their account in your app.

## Platform notes

- **On Apple TV** every call rejects with `unavailable`.
- **A profile field is `null`** when the user did not agree to share it or
  the app has no permission for it in the console.
- **`shippingAddress` is the default address**, or `null` when the user saved
  none. Kakao's SDK reads one address at a time.
- **`serviceTerms` in `signIn`** needs Kakao Sync turned on for the app.
- **A second sign-in** while one is open rejects with `busy`, as does a call
  while the app is in the background.
- **On iOS**, a user who returns from KakaoTalk without finishing gets `null`
  about a second later.
- **`failed` carries Kakao's code** in `reason`, such as `InvalidRequest` or
  `InsufficientScope`, and Kakao's text in `message`.
- **Android release builds** shrunk with `android.minify` need no rules of
  yours; the module ships Kakao's.
- **On the web** every call rejects with `unavailable`.
