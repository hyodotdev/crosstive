# @crosstive/screen-orientation

Reads which way the screen is turned, locks it to portrait or landscape, such
as for a video player, and reports each turn. Implemented in Swift, Kotlin,
and on the web with the Screen Orientation API.

**Works on:** iOS, Android, Web.

```ts
import { ScreenOrientation } from "@crosstive/screen-orientation";

if (await ScreenOrientation.supports("any-landscape")) {
  await ScreenOrientation.lock("any-landscape"); // turns the screen and keeps it on its side
}
await ScreenOrientation.unlock();

const subscription = ScreenOrientation.onChanged(({ orientation }) => {
  // "portrait", "portrait-down", "landscape-left", or "landscape-right"
});
```

## Install

```bash
npx crosstive add screen-orientation
npm install
```

Then build the app again: `npm run ios` or `npm run android`. On iOS a lock
can only narrow what `orientation` in `crosstive.json` allows: set it to
`"default"` to lock to landscape on an iPhone. An iPad locks only with
`UIRequiresFullScreen` set to `true` under `ios.infoPlist`, and one that shows
apps in windows, as from iPadOS 26 on, does not turn for a lock.

A video player hook, every lock, the iPad and large-screen Android limits, and
where a browser locks are in the
[documentation](https://crosstive.hyo.dev/modules/screen-orientation). Every
member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/screen-orientation/generated/reference.md),
which is generated from the module's Rust spec.
