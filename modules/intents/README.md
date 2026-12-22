# @crosstive/intents

Opens screens of the system and of other apps on Android, and returns what they answer, implemented in Kotlin.

**Works on:** Android.

```ts
import { Intents } from "@crosstive/intents";

await Intents.start({ action: "android.settings.WIFI_SETTINGS" });
await Intents.start({ data: "file:///path/to/ticket.pdf" });
```

For a web page, a phone number, or your app's settings, React Native's `Linking`
is enough and works on iOS too.

## Install

```bash
npx crosstive add intents
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Examples and behavior are in the
[documentation](https://crosstive.hyo.dev/modules/intents). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/intents/generated/reference.md),
which is generated from the module's Rust spec.
