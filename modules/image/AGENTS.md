# Image Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Image: the `Image` view and the `Images`
members that manage its cache.

- **Libraries:** SDWebImage 5.21.7 on iOS and tvOS (a Swift package; Nuke 14
  needs iOS 16) and Glide 5.0.9 on Android. Glide 5.0.10 depends on Kotlin's
  standard library 2.4, which React Native's Kotlin 2.2 cannot read, and Coil
  has no request priority; check both before raising a version.
- **A request starts only when what decides the bytes changes:** the source,
  the headers, the cache policy, or a view grown past the size it was decoded
  for. Every other prop applies to the picture on screen. Each view counts its
  requests (`generation`) and drops any answer to an earlier one, so a
  recycled row never shows a late picture.
- **Decoded size:** a picture is decoded no larger than it needs to cover the
  view. iOS does it in `CoverCoder`, which SDWebImage calls before its own
  coders and which turns the view's box into a covering thumbnail size;
  Android in the `Cover` downsample strategy. `downscale={false}` and
  `contentFit="none"` decode the whole picture (iOS asks for a box no picture
  reaches, which keeps a separate cache entry).
- **The disk keeps downloaded bytes, memory keeps decoded pictures.** A view
  of another size decodes its own copy from the bytes. `cachePath` returns
  the file of the bytes, which has no extension.
- **A full-size picture in memory serves a view of any size.** `prefetch`
  with `memory` (or of a file or data URI) decodes at full size under the
  memory key a `downscale={false}` view uses (`Pictures.fullSize` on both
  platforms). A downscaled view looks that key up first (iOS:
  `imageFromMemoryCache`; Android: an `onlyRetrieveFromCache` request whose
  `error` is the real one) and then its own. Glide answers that look-up inline
  only on a hit; a miss queues a job and logs `Load failed`, so Android looks
  up only the models `Pictures.hasFullSize` lists: added by `prefetch` and by
  full-size views, dropped on a miss, on `clearMemoryCache`, and when Glide trims
  its memory (`TRIM_MEMORY_UI_HIDDEN` and up). iOS reads SDWebImage's original
  cache from disk only: SDWebImage writes a picture decoded from disk for one
  view's box into memory under the original key, so reading memory there
  would hand a small decode to a larger view.
- **`onLoaded` reports the picture's own size,** read as it decodes
  (`CoverCoder` on iOS; on Android the `Cover` strategy, which Glide gives
  the upright source size, and a GIF's header) and cached by source. Android
  reads the header again (`Pictures.ownSize`) only after that cache lost it.
- **Sources:** Android reads `content://` through Glide's `Uri` loader and the
  content resolver. There is no `ph://`: SDWebImage would need its Photos
  plugin and the app's photo permission, and `@crosstive/media-library`
  gives a `file://` thumbnail instead. Anything without a scheme on Android is
  looked up as a drawable (release app pictures); a source that resolves to
  nothing fires `failed`.
- **A picture's pixel is a point, dp, or CSS pixel;** `@2x` in a file name and
  an Android density folder divide it, as for React Native's assets.
- **Corners are the runtime's:** the view container clips its child to the
  `style` radii and `overflow` on every platform. The module only crops a
  covering picture to its own bounds (`clipsToBounds`, `clipChildren`, CSS
  `overflow`); it never reads or copies a corner radius.
- **Credentials stay with their origin.** On a redirect, `HeaderDownload` on iOS and
  `keepCookiesHome` on Android keep `Authorization` and `Cookie` from another origin,
  as `fetch` does.
- **Android** registers its own Glide `ModelLoader` for `Remote` (an
  `http(s)` source with headers) with `registry.prepend`, so the app's Glide
  setup stays; it fetches with React Native's OkHttp client and reports
  progress. Requests use the application's `RequestManager`, so a view clears
  its own when it is detached. Below API 31, `blurRadius` blurs a copy of the
  bitmap (`Blur`) and the view gives the picture back to Glide only after the
  blur ends, since Glide reuses or recycles a bitmap it gets back; from API 31
  it is a `RenderEffect`. An `AnimatedImageDrawable` (animated WebP, API 28+)
  starts again at its first frame after `stop()`, so `stopAnimating` leaves it
  running and shows a still of its current frame in its place.
- **The web** draws an `<img>` per request over the placeholder; a picture
  with headers is fetched into a `blob:` URI. `autoplays={false}` and
  `stopAnimating` draw the current frame to a canvas.
- **BlurHash** is our own decoder of the published format in each language,
  32 pixels across, off the main thread, cached.
- **Verify:** Swift type-checks for iOS and tvOS 15.1 and the newest SDK with
  SDWebImage's headers, Kotlin compiles with `-Werror` against Glide 5.0.9
  and React Native's classes, `tsc` on `web/`, the conformance suite, then the
  view checks in [`apps/example`](../../apps/example/README.md) on a device:
  remote, data, file, and app pictures in debug and release; a fast-scrolled
  list with `recyclingKey`; a source change mid-load; fade only from the
  network; rounded corners; headers; an animated GIF and WebP with
  `autoplays={false}`; and memory with a hundred large photos.
