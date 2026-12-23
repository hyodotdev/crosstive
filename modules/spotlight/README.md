# @crosstive/spotlight

What is in your app, in the search of the iPhone and iPad, for React Native.
Implemented in Swift with Core Spotlight.

**Works on:** iOS.

```ts
import { Spotlight } from "@crosstive/spotlight";

await Spotlight.set([
  { id: "note-7", title: "Packing list", text: "Socks, tent, stove" },
]);

Spotlight.onOpened(({ id }) => console.log(`Show ${id}`));
```

## Install

```bash
npx crosstive add spotlight
npm install
```

Then build the app again: `npm run ios`.

Groups, pictures, and searching on in the app are in the
[documentation](https://crosstive.hyo.dev/modules/spotlight). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/spotlight/generated/reference.md),
which is generated from the module's Rust spec.
