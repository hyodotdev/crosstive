# @crosstive/foldable

How far a folding phone is open, the angle of its hinge, and where the fold
lies in your app's window. Implemented in Swift and Kotlin, and in TypeScript
on the web.

**Works on:** iOS, Android, Web.

```ts
import { Foldable } from "@crosstive/foldable";

const state = await Foldable.state(); // null on a device that does not fold
if (state?.fold?.partsWindow) {
  // Bent: lay out both sides of `state.fold` on their own.
}

const subscription = Foldable.onChanged(({ state }) => {
  console.log(state?.posture, state?.angle); // "half-open", 110
});
subscription.remove();
```

## Install

```bash
npx crosstive add foldable
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/foldable). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/foldable/generated/reference.md),
which is generated from the module's Rust spec.
