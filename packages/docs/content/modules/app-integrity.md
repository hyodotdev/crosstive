---
title: AppIntegrity
description: Proves to your server that a request comes from your app on a real device, with App Attest on iOS, and Play Integrity and attested keys on Android. Implemented in Swift and Kotlin.
generated: api app-integrity
---

```bash
npx crosstive add app-integrity
```

```ts
import { AppIntegrity } from "@crosstive/app-integrity";
import { Platform } from "react-native";

/** What the server needs to trust one request. */
export async function proofFor(body: string, keyId: string, hash: string) {
  return Platform.OS === "ios"
    ? await AppIntegrity.signIOS(keyId, body)
    : await AppIntegrity.tokenAndroid(hash);
}
```

A copied app, a script, or a changed build can call your server as well as your
app can. A proof lets the server tell them apart. **Only your server can check
it**: an app that checks itself can be changed to answer yes.

| Way                  | Platform | The server gets                                             | Use it                                    |
| -------------------- | -------- | ----------------------------------------------------------- | ----------------------------------------- |
| App Attest           | iOS      | One attestation per installation, one signature per request | On every iPhone and iPad                  |
| Play Integrity       | Android  | One token per request                                       | For an app on Google Play                 |
| Keystore attestation | Android  | Certificates of a key, one signature per request            | For devices or stores without Google Play |

`isAvailable()` tells whether App Attest or Google Play is there. Keep serving
users without them, with fewer rights if you must: the iOS simulator and some
devices have neither.

## Setup

- **iOS**: turn on App Attest for your app's ID in Apple's developer account. A
  build you run from your computer uses Apple's test servers, and one from
  TestFlight or the App Store always the real ones. Keys of one do not work with
  the other. To use the real ones earlier, set the entitlement in
  `crosstive.json`:

  ```json
  {
    "ios": {
      "entitlements": {
        "com.apple.developer.devicecheck.appattest-environment": "production"
      }
    }
  }
  ```

- **Android**: turn on the Play Integrity API in a Google Cloud project, and link
  the project in the app's integrity settings of the Play Console. `prepareAndroid` takes the project's number, not its name.
  Attested keys need no setup.

## App Attest on iOS

Once per installation, create a key and have Apple confirm it. Your server
sends a random `challenge` first, so an old attestation cannot be sent again.
The example keeps the key's ID with [`kv`](/modules/kv):

```bash
npx crosstive add kv
```

```ts
import { AppIntegrity, AppIntegrityError } from "@crosstive/app-integrity";
import { Kv } from "@crosstive/kv";
import { Platform } from "react-native";

const server = "https://example.com";

/** Returns the key's ID, or `null` where App Attest is missing. */
export async function registerDevice(): Promise<string | null> {
  if (Platform.OS !== "ios" || !AppIntegrity.isAvailable()) return null;
  const known = Kv.get("app-attest-key");
  if (known !== null) return known;

  const challenge = await fetch(`${server}/challenge`).then((r) => r.text());
  // Apple wants the same key again when a try fails, so keep it before anything can go wrong.
  const keyId =
    Kv.get("app-attest-pending") ?? (await AppIntegrity.createKeyIOS());
  Kv.set("app-attest-pending", keyId);
  const attestation = await AppIntegrity.attestKeyIOS(keyId, challenge).catch(
    (error) => {
      // Apple attests a key once. It did, but your server never heard of it: start over next time.
      if (error instanceof AppIntegrityError && error.code === "invalid-key") {
        Kv.remove("app-attest-pending");
      }
      throw error;
    },
  );
  const { ok } = await fetch(`${server}/devices`, {
    method: "POST",
    body: JSON.stringify({ keyId, attestation, challenge }),
  });
  if (!ok) throw new Error("The server refused this device.");
  Kv.set("app-attest-key", keyId);
  Kv.remove("app-attest-pending");
  return keyId;
}
```

Then sign each request that matters. Signing is quick and needs no network:

```ts
import { AppIntegrity } from "@crosstive/app-integrity";
import { Platform } from "react-native";

export async function send(url: string, keyId: string, body: string) {
  const headers: Record<string, string> = {};
  if (Platform.OS === "ios") {
    headers["X-Key"] = keyId;
    headers["X-Assertion"] = await AppIntegrity.signIOS(keyId, body);
  }
  return fetch(url, { method: "POST", headers, body });
}
```

Put a value from the server into `body`, so the same request cannot be sent
twice. The module hashes `challenge` and `body` with SHA-256, as Apple asks, so
the server compares with the hash of the same text.

On the server, decode the Base64 and follow
[Apple's steps](https://developer.apple.com/documentation/devicecheck/validating-apps-that-connect-to-your-server):
check the certificates of the attestation once, keep the public key, and check
the signature and the counter of each assertion with it.

A key is gone when the user deletes the app or moves to another device. When
`attestKeyIOS` or `signIOS` fails with `invalid-key`, forget both IDs and register again.

## Play Integrity on Android

Prepare it when the app starts, since this takes a few seconds, and ask for a
token when a request needs one. The example hashes the request with
[`crypto`](/modules/crypto):

```bash
npx crosstive add crypto
```

```ts
import { AppIntegrity } from "@crosstive/app-integrity";
import { Crypto } from "@crosstive/crypto";
import { Platform } from "react-native";

/** Call it when the app starts. */
export async function prepare(): Promise<void> {
  if (Platform.OS === "android") {
    await AppIntegrity.prepareAndroid("123456789012");
  }
}

/** The token for one request, or `null` on iOS. */
export async function tokenFor(body: string): Promise<string | null> {
  if (Platform.OS !== "android") return null;
  const digest = new Uint8Array(Crypto.digest("sha256", body));
  const hash = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return AppIntegrity.tokenAndroid(hash);
}
```

The hash ties the token to this request. Never pass the request itself: it would
reach Google as readable text. A token asked for while the module still prepares
waits, and when what was prepared has expired, the module prepares it again.

On the server, have Google
[decode the token](https://developer.android.com/google/play/integrity/standard#decrypt-and),
then compare `requestHash` with the hash of the body, and `packageName` with
your app's. `appRecognitionVerdict` tells whether it is the app you published,
and `deviceRecognitionVerdict` whether the device is a real one.

## Attested keys on Android

The device's secure hardware makes a key, and certificates that lead to Google's
root tell which app made it on which device:

```ts
import { AppIntegrity } from "@crosstive/app-integrity";
import { Platform } from "react-native";

/** The certificates to send to your server, once per installation. */
export async function registerDevice(challenge: string): Promise<string[]> {
  if (Platform.OS !== "android") return [];
  return AppIntegrity.createKeyAndroid("api", challenge);
}

/** The signature to send with one request, or `null` on iOS. */
export async function sign(body: string): Promise<string | null> {
  if (Platform.OS !== "android") return null;
  return AppIntegrity.signAndroid("api", body);
}
```

`certificates` are DER in Base64, the key's own first. On the server, check that
they lead to
[Google's root](https://developer.android.com/privacy-and-security/security-key-attestation),
that the first one holds your `challenge` and your app's signing certificate,
and that none was revoked. A signature is ECDSA with SHA-256 over the P-256
curve.

`"api"` is a name you choose. Creating a key with the same name again replaces
the old one.

## Errors

| Code               | When                                                            | Then                                            |
| ------------------ | --------------------------------------------------------------- | ----------------------------------------------- |
| `unavailable`      | The device has no App Attest, such as the simulator             | Let the server decide what such a device may do |
| `invalid-key`      | There is no such key, or Apple attested it before or refuses it | Create and register another one                 |
| `not-prepared`     | `tokenAndroid` before `prepareAndroid`                          | Prepare first                                   |
| `network`          | Apple or Google cannot be reached, or gets too many requests    | Wait 5 seconds, then longer; keep the same key  |
| `invalid-input`    | `prepareAndroid` got no project number                          | Pass the number from the Google Cloud console   |
| `play-unavailable` | Google Play is missing, turned off, or too old                  | Ask the user to update Google Play              |
| `failed`           | Another failure; `message` holds it                             | Fix what it names                               |

## Platform notes

- **Apple TV and the web** have none of this: every call rejects with
  `unavailable`.
- **Limits**: Google allows an app 10,000 tokens a day until you ask for more, and
  an installation can prepare 5 times a minute. Apple may refuse attestations
  when millions of devices register at once, so roll it out in steps.
- **Creating a key on Android** can need a network from Android 12 on, where the
  device fetches the keys that sign its certificates.
- **The emulator** makes attested keys, but their certificates do not lead to
  Google's root.

## Coming from `@expo/app-integrity`

- `createKeyIOS`, `attestKeyIOS`, and `signIOS` replace `generateKeyAsync`,
  `attestKeyAsync`, and `generateAssertionAsync`.
- `prepareAndroid` and `tokenAndroid` replace
  `prepareIntegrityTokenProviderAsync` and `requestIntegrityCheckAsync`, and an
  expired provider is prepared again for you.
- `createKeyAndroid` creates the key and returns its certificates in one call, and
  `signAndroid` signs with it.
