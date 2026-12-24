# @crosstive/screen-capture

Keeps sensitive screens, such as one with a card number, out of screenshots,
recordings, and the app switcher, reports when the user takes a screenshot or
records the screen, and draws a view of the app into a picture. Implemented in
Swift and Kotlin.

**Works on:** iOS, Android.

```ts
import { ScreenCapture } from "@crosstive/screen-capture";

await ScreenCapture.prevent("card"); // out of captures until allowed
await ScreenCapture.allow("card");

const { uri } = await ScreenCapture.capture({ view: "receipt" }); // by its nativeID

const subscription = ScreenCapture.onScreenshotTaken(({ takenAt }) => {
  // the user took a screenshot
});
```

Android blocks screenshots. iOS cannot: it covers the app with its launch
screen in the app switcher and while the screen is recorded or mirrored, and
reports screenshots after they are taken.

## Install

```bash
npx crosstive add screen-capture
npm install
```

Then build the app again: `npm run ios` or `npm run android`. The module needs
no setup; its Android permissions are granted at install.

A payment screen hook, a screenshot notice, hiding fields while recording, and
what each platform guarantees are in the
[documentation](https://crosstive.hyo.dev/modules/screen-capture). Every
member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/screen-capture/generated/reference.md),
which is generated from the module's Rust spec.
