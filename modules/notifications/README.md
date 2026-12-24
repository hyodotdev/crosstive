# @crosstive/notifications

Local notifications shown now or at a time, the number on the app's icon, and
the taps that open the app, local or remote. Implemented in Swift and Kotlin
with the system's notification APIs.

**Works on:** iOS, Android.

```ts
import { Notifications } from "@crosstive/notifications";

if ((await Notifications.requestPermission()) !== "denied") {
  await Notifications.show({ title: "Saved", body: "Your draft is safe." });
}
Notifications.onOpened(({ notification }) => {
  console.log("The user tapped", notification.title);
});
```

## Install

```bash
npx crosstive add notifications
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/notifications). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/notifications/generated/reference.md),
which is generated from the module's Rust spec.
