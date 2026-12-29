---
title: Image
description: A picture view with caching, BlurHash placeholders, and cross-fades, implemented in Swift with SDWebImage, in Kotlin with Glide, and with an img element on the web.
generated: api image
---

```bash
npx crosstive add image
```

```tsx
import { Image } from "@crosstive/image";

<Image
  source="https://example.com/photo.jpg"
  style={{ width: "100%", aspectRatio: 3 / 2 }}
/>;
```

The picture fills the view and is cropped where it does not fit, because
`contentFit` is `cover` unless set. Its size comes from `style`, like any
`View`; a picture never sizes the view itself.

## Setup

Nothing. On iOS and Apple TV the module brings SDWebImage 5.21.7 into the app
as a Swift package, and on Android Glide 5.0.9. Pictures are decoded at the
size the view draws them, off the main thread, and kept in a memory and a disk
cache that the app shares between screens.

## A remote avatar

A BlurHash shows the picture's colors while it loads, and `transitionMs` fades
the picture in over it. A picture already in memory shows at once, without a
fade.

```tsx
import { Image } from "@crosstive/image";

export function Avatar({ url, hash }: { url: string; hash: string }) {
  return (
    <Image
      source={url}
      blurhash={hash} // as made by a BlurHash encoder on the server
      transitionMs={200}
      description="Profile photo"
      style={{ width: 48, height: 48, borderRadius: 24 }}
    />
  );
}
```

`placeholder` takes a picture instead of a hash: one of the app, or one
already cached, such as a small thumbnail. It wins over `blurhash` when both
are set, and both stay hidden once the picture shows.

## Rounded corners

Write `borderRadius` in `style`, as in the avatar above, or the per-corner
radii such as `borderTopLeftRadius`. The view clips the picture to its corners
on every platform, because it hides what overflows unless its style sets
`overflow: "visible"`.

## A picture of the app

`source` takes a URI, and React Native's `Image.resolveAssetSource` gives the one
of a picture bundled with the app:

```ts
// assetUri.ts
import { Image } from "react-native";

export const assetUri = (asset: number): string =>
  Image.resolveAssetSource(asset)?.uri ?? "";
```

React Native for Web has no such function. An app that also runs on the web adds a
second file, which only the web build takes:

```js
// assetUri.web.js
import { getAssetByID } from "react-native-web/dist/modules/AssetRegistry";

export function assetUri(asset) {
  const { httpServerLocation, name, type } = getAssetByID(asset);
  return `${httpServerLocation}/${name}.${type}`;
}
```

```tsx
import { Image } from "@crosstive/image";

import { assetUri } from "./assetUri";

export function Logo() {
  return (
    <Image
      source={assetUri(require("./logo.png"))}
      contentFit="contain"
      style={{ width: 120, height: 40 }}
    />
  );
}
```

A picture of the app keeps its density: where `contentFit` shows the picture
at its own size, `logo@2x.png` takes half its pixels in points, as in React
Native's `Image`. The web draws one picture pixel per CSS pixel.

## Pictures in a list

A row that a list reuses for another item keeps its old picture until the new
one loads when `recyclingKey` stays the same, and starts empty when it
changes. Give each item its own key, so a reused row never shows another
item's picture.

```tsx
import { FlatList, Text, View } from "react-native";
import { Image } from "@crosstive/image";

type Product = { id: string; name: string; photo: string; hash: string };

export function Products({ items }: { items: Product[] }) {
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <View style={{ flexDirection: "row", gap: 12, padding: 12 }}>
          <Image
            source={item.photo}
            blurhash={item.hash}
            recyclingKey={item.id}
            priority="low"
            style={{ width: 64, height: 64, borderRadius: 8 }}
          />
          <Text>{item.name}</Text>
        </View>
      )}
    />
  );
}
```

The same works in FlashList, which reuses rows more often. A row that scrolls
away cancels its request, and an answer to an earlier request never shows.
`priority="low"` lets the pictures on screen load first; on the web it also
makes the browser load the picture only when it nears the screen.

## A private picture

`headers` go with the request, such as a token for a picture only the signed-in
user may see.

```tsx
import { Image } from "@crosstive/image";

export function Receipt({ id, token }: { id: string; token: string }) {
  return (
    <Image
      source={`https://api.example.com/receipts/${id}.png`}
      headers={{ Authorization: `Bearer ${token}` }}
      cachePolicy="memory" // keeps it off the disk
      contentFit="contain"
      style={{ width: "100%", aspectRatio: 1 }}
    />
  );
}
```

When the server redirects to another origin (scheme, host, or port), the headers go
along, except `Authorization` and `Cookie`.

The cache stores a picture by its URL, not by its headers. Use
`cachePolicy="memory"` or `"none"` for a picture that must not be written to
disk. On the web the picture is fetched with `fetch`, so the server must allow
the page's origin (CORS).

## Loading before it shows

`Images.prefetch` loads pictures into the cache, so the next screen shows them
at once. It resolves `true` when every one arrived. Its options take
`headers` and a `cachePolicy`, which is `disk` unless set.

```tsx
import { Button } from "react-native";
import { Images } from "@crosstive/image";

export function OpenGallery({
  urls,
  open,
}: {
  urls: string[];
  open: () => void;
}) {
  return (
    <Button
      title="Gallery"
      onPress={async () => {
        await Images.prefetch(urls.slice(0, 6));
        open();
      }}
    />
  );
}
```

With `disk`, a remote picture's bytes are kept on disk and decoded when a view
shows it. With `memory`, a picture is decoded into memory and shows at once in a
view of any size. It takes the memory of its full size there, so `disk` is the
better choice for most screens.

## Clearing the cache

A settings screen can show how much space pictures take and free it.

```tsx
import { useEffect, useState } from "react";
import { Button, Platform, Text, View } from "react-native";
import { Images } from "@crosstive/image";

export function PictureCache() {
  const [bytes, setBytes] = useState<number | null>(null);
  const native = Platform.OS === "ios" || Platform.OS === "android";
  useEffect(() => {
    if (native) Images.diskCacheSize().then(setBytes);
  }, [native]);
  if (!native) return null; // the browser manages its own cache
  return (
    <View>
      <Text>Pictures: {((bytes ?? 0) / 1_000_000).toFixed(1)} MB</Text>
      <Button
        title="Clear"
        onPress={async () => {
          await Images.clearMemoryCache();
          await Images.clearDiskCache();
          setBytes(await Images.diskCacheSize());
        }}
      />
    </View>
  );
}
```

`Platform.OS === "ios"` is also true on Apple TV. `Images.cachePath` gives the
`file://` URI of a remote picture's cached bytes, to share or save it, or
`null` when it is not on disk. The file has no extension.

## Animated pictures

GIF, APNG, and animated WebP play as soon as they load. `autoplays={false}`
shows the first frame, and the ref's `startAnimating` and `stopAnimating`
play and pause.

```tsx
import { useRef } from "react";
import { Pressable } from "react-native";
import { Image, type ImageHandle } from "@crosstive/image";

export function Sticker({ url }: { url: string }) {
  const sticker = useRef<ImageHandle>(null);
  return (
    <Pressable
      onPressIn={() => sticker.current?.startAnimating()}
      onPressOut={() => sticker.current?.stopAnimating()}
    >
      <Image
        ref={sticker}
        source={url}
        autoplays={false}
        style={{ width: 96, height: 96 }}
      />
    </Pressable>
  );
}
```

## Events

| Event           | When                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| `onLoadStarted` | A request starts: the source changed, the view got a size, or it came back on screen.                  |
| `onProgressed`  | Bytes of a remote picture arrived. `total` is `null` when the server sends no length.                  |
| `onLoaded`      | The picture is on screen, with its own size in pixels, where it came from, and whether it is animated. |
| `onFailed`      | The picture could not be fetched or decoded, or `source` is not a URI. The placeholder shows again.    |

Every event carries the `source` it is about. A view sends events only for
the request it shows, so a fast-scrolling list never gets a late answer.

`onLoaded`'s `width` and `height` are the picture's own pixels, turned upright,
whatever size it was decoded at. They give the shape before layout:

```tsx
import { useState } from "react";
import { Image } from "@crosstive/image";

export function Photo({ url }: { url: string }) {
  const [ratio, setRatio] = useState(1);
  return (
    <Image
      source={url}
      onLoaded={({ width, height }) => setRatio(width / height)}
      style={{ width: "100%", aspectRatio: ratio }}
    />
  );
}
```

## Memory

A picture larger than the view is decoded no larger than it needs to cover the
view, which keeps a list of photos from taking hundreds of megabytes.
`downscale={false}` decodes the whole picture, for a view that zooms;
`contentFit="none"` does too, since it shows the picture at its own size,
one picture pixel to one point. Android cannot draw more than about 25 million
pixels, and up to Android 8.1 no side longer than 4096, so it decodes a larger
picture to that size. A view that leaves the screen gives its picture back to the memory cache, which the system empties when
memory runs low.

## Formats

| Format     | iOS, Apple TV     | Android                | Web      |
| ---------- | ----------------- | ---------------------- | -------- |
| JPEG, PNG  | Yes               | Yes                    | Yes      |
| GIF        | Animated          | Animated               | Animated |
| WebP       | Animated          | Animated on Android 9+ | Animated |
| APNG       | Animated          | First frame            | Animated |
| HEIC, HEIF | Yes               | Android 9+             | Safari   |
| AVIF       | Stills on iOS 16+ | Android 12+            | Yes      |
| SVG        | No                | No                     | Yes      |

`data:image/...;base64,` URIs and `file://` paths are read like any other
source, and on Android so are `content://` URIs, such as those a picker or
the share sheet gives. A photo from the Photos library on iOS has no URI the
view reads: pass the `file://` URI that `MediaLibrary.thumbnail` gives from
`@crosstive/media-library`.

## Differences from React Native's Image

| React Native `Image`                      | `@crosstive/image`                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `source={{ uri, headers }}`               | `source` is a string; `headers` is its own prop.                            |
| `source={require("./a.png")}`             | `source={assetUri(require("./a.png"))}`, [as above](#a-picture-of-the-app). |
| `resizeMode`                              | `contentFit`, with `scale-down`, and `contentPosition` for the anchor.      |
| `defaultSource`, `loadingIndicatorSource` | `placeholder` or `blurhash`, with a fade.                                   |
| `onLoad`, `onError`, `onProgress`         | `onLoaded`, `onFailed`, `onProgressed`, each with the `source`.             |
| `Image.prefetch(url)`                     | `Images.prefetch(urls, options)`, with headers and a cache policy.          |
| `Image.getSize`                           | `onLoaded`'s `width` and `height`.                                          |
| A cache only on iOS                       | The same memory and disk cache on iOS and Android.                          |
| `children` with `ImageBackground`         | Put the `Image` behind other views with `position: "absolute"`.             |

## Platform notes

- **Apple TV:** the same code as iOS. A picture of a few megabytes is common on
  a TV; it is still decoded only at the size the view draws it.
- **Android:** the app's own Glide setup, if it has one, stays in effect.
  Remote pictures are fetched with React Native's HTTP client, so its cookies
  and interceptors apply. An `http://` source needs the app to allow
  cleartext traffic.
- **Web:** the browser decodes and caches pictures, so `downscale` has no effect and
  the cache members are not on the web. `cachePolicy` matters only as `none` for
  a picture with `headers`, which is then fetched each time.
  `onProgressed` comes only for a picture with `headers`. `tintColor` uses a
  CSS mask, which needs the server to allow the page's origin (CORS).
  `animated` is read with the browser's `ImageDecoder` for GIF, WebP, APNG,
  and AVIF addresses, and is `false` where it cannot tell.
- **Animation:** `startAnimating` goes on from the frame where the picture stopped on
  iOS, and for a GIF on Android. On the web, and for WebP on Android, the picture
  shows where it would be without the stop.
- **Tint:** `tintColor` colors still pictures on iOS; Android and the web also
  color animated ones.
- **Blur:** `blurRadius` is in points of the view. Android 12+ and the web
  blur animated pictures too; iOS and older Android blur still pictures only.
