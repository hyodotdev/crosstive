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
- **`onLoaded` reports the picture's own size,** read from its header
  (`CoverCoder` on iOS, `Pictures.ownSize` off the main thread on Android) and
  cached by source.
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
- **Android** registers its own Glide `ModelLoader` for `Remote` (an
  `http(s)` source with headers) with `registry.prepend`, so the app's Glide
  setup stays; it fetches with React Native's OkHttp client and reports
  progress. Requests use the application's `RequestManager`, so a view clears
  its own when it is detached. Below API 31, `blurRadius` blurs a copy of the
  bitmap (`Blur`); from API 31 it is a `RenderEffect`.
- **The web** draws an `<img>` per request over the placeholder; a picture
  with headers is fetched into a `blob:` URI. `autoplay={false}` and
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
  `autoplay={false}`; and memory with a hundred large photos.
