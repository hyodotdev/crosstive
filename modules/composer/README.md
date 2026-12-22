# @crosstive/composer

The system's screens for an email and a text message, filled in by the app and
sent by the user, implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { Composer } from "@crosstive/composer";

if (await Composer.canSendMail()) {
  const result = await Composer.mail({
    to: ["support@example.com"],
    subject: "Order 1042",
    body: "Hello,",
  }); // "sent", "saved", "cancelled", or "unknown"
}
```

## Install

```bash
npx crosstive add composer
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/composer). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/composer/generated/reference.md),
which is generated from the module's Rust spec.
