# @crosstive/calls

Calls of a React Native app that look like the phone's own: they ring on the lock
screen, show in the car, and answer to a headset's button. CallKit and call pushes in
Swift, and Android's telephony library in Kotlin.

**Works on:** iOS, Android.

```ts
import { Calls } from "@crosstive/calls";

Calls.onAnswered(({ id }) => console.log(`Connect ${id} now`));

/** Rings for a friend who calls. */
export const ring = (id: string, name: string) =>
  Calls.showIncoming({ id, name, handle: name });
```

The sound and the picture of the call are yours, such as with WebRTC.

## Install

```bash
npx crosstive add calls
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/calls). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/calls/generated/reference.md),
which is generated from the module's Rust spec.
