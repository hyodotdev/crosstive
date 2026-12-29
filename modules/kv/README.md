# @crosstive/kv

Persistent key-value storage for React Native. Calls are synchronous, values
survive app restarts, and the engine is one Rust implementation on iOS,
Android, Apple TV, and the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { Kv, KvError } from "@crosstive/kv";

Kv.set("token", "abc");
Kv.get("token"); // 'abc'
Kv.get("missing"); // null

try {
  Kv.keys();
} catch (error) {
  if (error instanceof KvError) {
    console.log(error.code); // 'failed' | 'unreadable'
  }
}
```

## Install

```bash
npx crosstive add kv
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/kv). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/kv/generated/reference.md),
which is generated from the module's Rust spec.
