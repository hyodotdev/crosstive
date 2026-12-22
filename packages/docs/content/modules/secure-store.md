---
title: SecureStore
description: Small secrets encrypted by the Keychain on Apple platforms, a Keystore key on Android, and a key the browser keeps on the web.
generated: api secure-store
---

```bash
npx crosstive add secure-store
```

```ts
import { SecureStore } from "@crosstive/secure-store";

await SecureStore.set("session", "a secret");
const session = await SecureStore.get("session"); // null when missing
await SecureStore.remove("session");
```

## Setup

Nothing. For larger data that is not secret, use [Kv](/modules/kv).

## Asking for a face or fingerprint first

The store has no option that makes the system ask. Call
[`Device.authenticate`](/modules/device#confirming-the-user) and read the
value after it returns `true`.

This example also uses [Device](/modules/device), which
[needs a text](/modules/device#setup) in `crosstive.json`.

```bash
npx crosstive add device
```

```ts
import { Device, DeviceError } from "@crosstive/device";
import { SecureStore } from "@crosstive/secure-store";
import { Platform } from "react-native";

export async function readSession(): Promise<string | null> {
  // Browsers and Apple TV have no such prompt.
  if (Platform.OS === "web" || Platform.isTV) return null;
  try {
    if (!(await Device.authenticate("Confirm it is you"))) return null;
  } catch (error) {
    // No face or finger enrolled, or too many tries: let the user sign in.
    if (error instanceof DeviceError) return null;
    throw error;
  }
  return SecureStore.get("session");
}
```

That check runs in your JavaScript: the Keychain and the Keystore give the
value to the app whenever the device is unlocked.

## Replacing expo-secure-store

`importFromExpo` moves a value that expo-secure-store saved with its default
options, so an update from an Expo app keeps its users signed in:

```ts
const session =
  (await SecureStore.get("session")) ??
  (await SecureStore.importFromExpo("session"));
```

The old copy is deleted only after the value is stored here. Values saved with
`requireAuthentication` or a `keychainService` of their own are not read. When
the user signs out, call `importFromExpo` before `remove`, so that no old copy
is left to import later.

## Errors

A failed call rejects with a `SecureStoreError`.

| `code`   | When                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------- |
| `locked` | The device is locked; secrets open only while it is not                                        |
| `failed` | The system or the browser reported a failure, such as full storage; `message` says what it was |

## On the web

The browser encrypts each value with a key that it never shows to a script, and
keeps both in IndexedDB. Someone who copies the browser's files gets no secret.
A script that runs on your page can still call `SecureStore.get`, so this
protects less than the Keychain: where you can, keep a web session in an
`HttpOnly` cookie. The page has to be served over HTTPS, or from `localhost`.

## Platform notes

- **iOS keeps the Keychain** when the app is deleted, so a value can still be
  there after a new install. Android deletes it with the app.
- **On Android a value restored from a backup** reads as `null`, because the
  key never leaves the device. An app Crosstive builds has backups off. If you
  turn them on in `native/android/AndroidManifest.xml`, leave
  `crosstive.secure-store.xml` out with `android:fullBackupContent` and
  `android:dataExtractionRules`.
