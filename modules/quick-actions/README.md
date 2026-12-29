# @crosstive/quick-actions

Sets the actions that a long press on the app's icon shows, and tells which one the user chose, implemented in Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { QuickActions } from "@crosstive/quick-actions";

await QuickActions.set([
  { id: "new-note", title: "New note", symbolIOS: "square.and.pencil" },
]);

QuickActions.onChosen(({ id }) => console.log(id));
```

## Install

```bash
npx crosstive add quick-actions
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Examples and behavior are in the
[documentation](https://crosstive.hyo.dev/modules/quick-actions). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/quick-actions/generated/reference.md),
which is generated from the module's Rust spec.
