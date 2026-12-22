# @crosstive/app-integrity

Proves to your server that a request comes from your app on a real device: App Attest on iOS, implemented in Swift, and Play Integrity and attested keys on Android, implemented in Kotlin.

**Works on:** iOS, Android.

```ts
import { AppIntegrity } from "@crosstive/app-integrity";
import { Platform } from "react-native";

/** `challenge` is a random value from your server, and `hash` the SHA-256 of `body`. */
export async function prove(body: string, hash: string, challenge: string) {
  if (Platform.OS === "android") {
    // Prepare once when the app starts, then ask for one token per request.
    await AppIntegrity.prepareAndroid("123456789012");
    return { token: await AppIntegrity.tokenAndroid(hash) };
  }
  if (Platform.OS === "ios") {
    // Create and attest one key per installation, then sign each request.
    const keyId = await AppIntegrity.createKeyIOS();
    const attestation = await AppIntegrity.attestKeyIOS(keyId, challenge);
    const assertion = await AppIntegrity.signIOS(keyId, body);
    return { keyId, attestation, assertion };
  }
  return null;
}
```

Your server checks every proof. The app cannot check itself.

## Install

```bash
npx crosstive add app-integrity
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

The steps for the app and the server are in the
[documentation](https://crosstive.hyo.dev/modules/app-integrity). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/app-integrity/generated/reference.md),
which is generated from the module's Rust spec.
