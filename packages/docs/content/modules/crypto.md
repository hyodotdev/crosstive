---
title: Crypto
description: SHA-2 digests and secure random bytes, implemented once in Rust.
generated: api crypto
---

```bash
npx crosstive add crypto
```

```ts
import { Crypto } from "@crosstive/crypto";

const token = Crypto.randomBytes(32);
const digest = Crypto.digest("sha256", token);
const textDigest = Crypto.digest("sha256", "hello");
```

`Crypto.digest` takes an `ArrayBuffer`, a `Uint8Array`, any other typed array,
or a `DataView`, of which it hashes the bytes the view shows, and a string,
which it hashes as UTF-8. Both members return an `ArrayBuffer`. To show a
digest, convert it:

```ts
const hex = [...new Uint8Array(digest)]
  .map((byte) => byte.toString(16).padStart(2, "0"))
  .join("");
```

## Behavior

- **`Crypto.digest` runs on the JavaScript thread** and blocks it for as long
  as the hash takes. Hash large inputs in pieces if the pause matters to your
  screen.
- **Random bytes come from the operating system's secure generator** on iOS
  and Android, and from `crypto.getRandomValues` on the web.
- **`Crypto.randomBytes` has an upper limit per call** and throws
  `CryptoError` with the code `length-too-large` above it. The error carries
  the limit.

## Handling errors

```ts
import { Crypto, CryptoError } from "@crosstive/crypto";

try {
  Crypto.randomBytes(1_000_000);
} catch (error) {
  if (error instanceof CryptoError && error.code === "length-too-large") {
    console.log(`Ask for at most ${error.max} bytes`);
  }
}
```

## Platform notes

The same Rust code runs on iOS, Android, Apple TV, and the web, so a digest
of the same bytes is the same on all four.
