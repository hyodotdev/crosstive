# @crosstive/contacts

The device's contacts: read, add, and change them, and let the user choose one in the system's own list, which needs no permission. Implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { Contacts } from "@crosstive/contacts";

const chosen = await Contacts.pick(); // null when the user closed the list
console.log(chosen?.name, chosen?.phones[0]?.value);
```

## Install

```bash
npx crosstive add contacts
npm install
```

Set `NSContactsUsageDescription` under `ios.infoPlist` in `crosstive.json`.

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/contacts). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/contacts/generated/reference.md),
which is generated from the module's Rust spec.
