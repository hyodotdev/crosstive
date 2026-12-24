# @crosstive/secure-store

Small secrets encrypted by the Keychain on Apple platforms, a Keystore key on Android, and a key the browser keeps on the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { SecureStore } from "@crosstive/secure-store";

await SecureStore.set("session", "a secret");
const session = await SecureStore.get("session"); // null when missing
await SecureStore.remove("session");
```

## Install

```bash
npx crosstive add secure-store
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/secure-store). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/secure-store/generated/reference.md),
which is generated from the module's Rust spec.
