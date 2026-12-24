# @crosstive/image

A picture view with caching, BlurHash placeholders, and cross-fades,
implemented in Swift with SDWebImage, in Kotlin with Glide, and with an img
element on the web.

**Works on:** iOS, Android, Apple TV, Web (part of it).

```tsx
import { Image } from "@crosstive/image";

<Image
  source="https://example.com/photo.jpg"
  blurhash="LEHV6nWB2yk8pyo0adR*.7kCMdnj"
  transitionMs={200}
  style={{ width: 96, height: 96, borderRadius: 48 }}
/>;
```

## Install

```bash
npx crosstive add image
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

It shows `https://`, `file://`, `data:`, Android `content://`, and app
pictures (through `Image.resolveAssetSource`), decodes them at the size the view draws them,
and keeps them in a memory and a disk cache. `Images.prefetch` loads pictures
before a screen shows them.

Lists, headers, prefetching, the cache, rounded corners, formats, and platform
differences are in the
[documentation](https://crosstive.hyo.dev/modules/image). Every prop, command,
event, and type is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/image/generated/reference.md),
which is generated from the module's Rust spec.
