# @crosstive/crypto

Digests, HMAC, AES-GCM encryption, UUIDs, and secure random bytes for React
Native. Calls are synchronous and run one Rust implementation on iOS, Android,
Apple TV, and the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { Crypto, CryptoError } from "@crosstive/crypto";

const key = Crypto.randomBytes(32); // ArrayBuffer
const digest = Crypto.digest("sha256", key); // ArrayBuffer, 32 bytes
const viewDigest = Crypto.digest("sha256", new Uint8Array(key, 0, 16)); // the bytes of the view
const textDigest = Crypto.digest("sha256", "hello"); // hashes the UTF-8 bytes

try {
  Crypto.randomBytes(2 ** 24);
} catch (error) {
  if (error instanceof CryptoError && error.code === "length-too-large") {
    console.log(error.max); // 1048576
  }
}
```

## Install

```bash
npx crosstive add crypto
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/crypto). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/crypto/generated/reference.md),
which is generated from the module's Rust spec.
