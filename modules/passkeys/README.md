# @crosstive/passkeys

Signs users in with a passkey instead of a password, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```ts
import { Passkeys } from "@crosstive/passkeys";

// Options from your server, in the JSON form of WebAuthn
const options = await fetch("https://example.com/passkeys/options").then(
  (answer) => answer.json(),
);
const passkey = await Passkeys.get(options); // null: the user closed the sheet
```

## Install

```bash
npx crosstive add passkeys
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/passkeys). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/passkeys/generated/reference.md),
which is generated from the module's Rust spec.
