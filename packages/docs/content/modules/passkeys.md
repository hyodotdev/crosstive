---
title: Passkeys
description: Signs users in with Face ID, a fingerprint, or the screen lock instead of a password. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api passkeys
---

```bash
npx crosstive add passkeys
```

A passkey belongs to a website, and your server checks it. The server sends the
options, the module asks the user, and the answer goes back:

```ts
import { Passkeys } from "@crosstive/passkeys";

const server = "https://example.com/passkeys";

const post = (path: string, body?: unknown) =>
  fetch(`${server}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

/** Whether the user is signed in now. */
export async function signIn(): Promise<boolean> {
  const options = await (await post("sign-in/options")).json();
  const passkey = await Passkeys.get(options);
  if (passkey === null) return false; // the user closed the sheet
  return (await post("sign-in", passkey)).ok;
}

/** Adds a passkey to the account that is signed in. */
export async function addPasskey(): Promise<boolean> {
  const options = await (await post("new/options")).json();
  const passkey = await Passkeys.create(options);
  if (passkey === null) return false;
  return (await post("new", passkey)).ok;
}
```

Options and answers have the JSON form of the
[WebAuthn standard](https://www.w3.org/TR/webauthn-3/#sctn-parseCreationOptionsFromJSON),
so a WebAuthn library for your server, such as
[SimpleWebAuthn](https://simplewebauthn.dev), makes and checks them. A passkey
the user creates in the app also works on your website, and on their other
devices.

iOS reads only a part of the options:

- **It needs the website:** `rp.id` for `create` and `rpId` for `get`. The standard
  lets a server leave them out; on iOS the call then rejects with `invalid-options`.
- **It does not use** `pubKeyCredParams`, `timeout`, `extensions`, `hints`, and, in
  `authenticatorSelection`, anything but `userVerification`. Its passkeys sign with
  ES256, so let your server accept `-7`, and `clientExtensionResults` is always empty.

## Setup

The website has to name the app, or every call rejects with `failed`. In all of
the below, `example.com` is the `rp.id` your server sends.

### iOS

1. Name the website in `crosstive.json`, and build the app again:

   ```json
   {
     "ios": {
       "teamId": "ABCDE12345",
       "entitlements": {
         "com.apple.developer.associated-domains": [
           "webcredentials:example.com"
         ]
       }
     }
   }
   ```

2. Serve this file, as `application/json` and without a redirect, at
   `https://example.com/.well-known/apple-app-site-association`. The name is your
   team ID and the bundle identifier:

   ```json
   { "webcredentials": { "apps": ["ABCDE12345.com.example.app"] } }
   ```

Apple's servers read the file and can keep an old one for a day. While you
develop, write `webcredentials:example.com?mode=developer` instead, and turn on
**Settings > Developer > Associated Domains Development** on the device.

### Android

1. Serve this file at `https://example.com/.well-known/assetlinks.json`, with the
   package name and the SHA-256 of the certificate the app is signed with:

   ```json
   [
     {
       "relation": [
         "delegate_permission/common.handle_all_urls",
         "delegate_permission/common.get_login_creds"
       ],
       "target": {
         "namespace": "android_app",
         "package_name": "com.example.app",
         "sha256_cert_fingerprints": ["AB:CD:…"]
       }
     }
   ]
   ```

   Name every certificate: the debug keystore, and the app signing key Google Play
   shows under **App integrity**. Print a keystore's with
   `keytool -list -v -keystore <keystore> -alias <alias>`.

2. Let your server accept the app as an origin. Android sends
   `android:apk-key-hash:` and the same SHA-256 in base64url, where iOS and
   browsers send `https://example.com`.

### The web

Nothing. The page has to be on `rp.id` or a subdomain of it, over `https://`, or
on `localhost`.

## Offer it where it works

`supported()` tells whether the system has passkeys: iOS, Android 9 and later,
and current browsers. Keep another way to sign in for everyone else, and for a
user without a passkey:

```tsx
import { Passkeys, PasskeysError } from "@crosstive/passkeys";
import { useState } from "react";
import { Button, Text, View } from "react-native";

export function PasskeyButton({ signIn }: { signIn: () => Promise<boolean> }) {
  const [message, setMessage] = useState("");
  if (!Passkeys.supported()) return null;

  const press = async () => {
    try {
      await signIn();
    } catch (error) {
      if (!(error instanceof PasskeysError)) throw error;
      setMessage(
        error.code === "not-found"
          ? "There is no passkey on this device yet."
          : error.message,
      );
    }
  };

  return (
    <View>
      <Button title="Sign in with a passkey" onPress={press} />
      <Text>{message}</Text>
    </View>
  );
}
```

## Errors

| Code              | When                                                        | Then                                         |
| ----------------- | ----------------------------------------------------------- | -------------------------------------------- |
| `unavailable`     | The device has no passkeys, or no password manager for them | Offer another way to sign in                 |
| `exists`          | `excludeCredentials` names a passkey this device has        | Tell the user it is there already            |
| `not-found`       | Android only: the device has no passkey for the website     | Offer another way, then add a passkey        |
| `busy`            | A sheet is open, or the app is not on screen                | Call it from a button                        |
| `invalid-options` | The options lack something; `message` names it              | Fix the options on the server                |
| `failed`          | Anything else, mostly a website that does not name the app  | Check the [setup](#setup) and read `message` |

iOS and browsers show their own message when there is no passkey, and return
`null`. iOS reports `exists` from iOS 18 on, and returns `null` before. Before iOS 17.4 it
ignores `excludeCredentials` and offers another passkey, so check on your server too.
