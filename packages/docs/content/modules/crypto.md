---
title: Crypto
description: Digests, HMAC, AES-GCM encryption, UUIDs, and secure random bytes, implemented once in Rust.
generated: api crypto
---

```bash
npx crosstive add crypto
```

```ts
import { Crypto } from "@crosstive/crypto";

const id = Crypto.randomUuid(); // "3f0c…"
const token = Crypto.randomBytes(32);
const digest = Crypto.digest("sha256", token);
const textDigest = Crypto.digest("sha256", "hello");
```

Every member that takes data takes an `ArrayBuffer`, a `Uint8Array`, any other typed array,
or a `DataView`, of which it reads the bytes the view shows, and a string,
which it reads as UTF-8. Results are an `ArrayBuffer`. To show a
digest, convert it:

```ts
const hex = [...new Uint8Array(digest)]
  .map((byte) => byte.toString(16).padStart(2, "0"))
  .join("");
```

## Encrypt data

`Crypto.encrypt` locks data with a key. `Crypto.decryptText` opens it with the
same one, and `Crypto.decrypt` returns the bytes of what was not text. Keep the key in [SecureStore](/modules/secure-store), and the
encrypted data anywhere:

```ts
import { Crypto } from "@crosstive/crypto";

const key = Crypto.randomBytes(32);
const encrypted = Crypto.encrypt(key, "Meet at noon");

const text = Crypto.decryptText(key, encrypted);
```

SecureStore keeps text, so write the bytes of the key as hexadecimal digits:

```bash
npx crosstive add secure-store
```

```ts
import { Crypto } from "@crosstive/crypto";
import { SecureStore } from "@crosstive/secure-store";

let key: Promise<Uint8Array> | undefined;

/** The key of this device. Two calls at once share it, so only one is ever made. */
export const notesKey = () =>
  (key ??= readKey().catch((error) => {
    // SecureStore can be locked for now, so the next call tries again.
    key = undefined;
    throw error;
  }));

async function readKey(): Promise<Uint8Array> {
  const kept = await SecureStore.get("notes-key");
  if (kept !== null) {
    return Uint8Array.from(kept.match(/../g) ?? [], (pair) =>
      parseInt(pair, 16),
    );
  }
  const made = new Uint8Array(Crypto.randomBytes(32));
  const digits = [...made].map((byte) => byte.toString(16).padStart(2, "0"));
  await SecureStore.set("notes-key", digits.join(""));
  return made;
}
```

The cipher is AES-GCM, with a key of 16 or 32 bytes. The result holds a fresh
nonce of 12 bytes, the encrypted data, and a tag of 16 bytes, in this order, so
CryptoKit reads it as `AES.GCM.SealedBox(combined:)`. `decrypt` throws
`decryption-failed` for another key and for data that was changed. A password
is not a key: it is far easier to guess than 32 random bytes.

## Sign a request

A server that shares a secret with your app checks the HMAC of what you send:

```ts
import { Crypto } from "@crosstive/crypto";

const body = JSON.stringify({ amount: 5 });
const signature = Crypto.hmac("sha256", "the shared secret", body);
```

## Behavior

- **Every call runs on the JavaScript thread** and blocks it for as long as the
  work takes: about a millisecond for each megabyte or less.
- **`"md5"` and `"sha1"` are broken.** They are here for a service that asks for
  them, such as a checksum of an upload.
- **Random bytes come from the operating system's secure generator** on iOS
  and Android, and from `crypto.getRandomValues` on the web.
- **`Crypto.randomBytes` returns at most 1 MiB per call** and throws
  `CryptoError` with the code `length-too-large` above that. The error carries
  the limit.

## Handling errors

```ts
import { Crypto, CryptoError } from "@crosstive/crypto";

try {
  Crypto.randomBytes(2_000_000);
} catch (error) {
  if (error instanceof CryptoError && error.code === "length-too-large") {
    console.log(`Ask for at most ${error.max} bytes`);
  }
}
```

## Platform notes

The same Rust code runs on iOS, Android, Apple TV, and the web, so a digest
of the same bytes is the same on all four.
