---
title: WebViews
description: Web pages inside the app, with messages both ways, on iOS, Android, and the web.
generated: api web-views
---

```bash
npx crosstive add web-views
```

```tsx
import { WebView } from "@crosstive/web-views";

export function Help() {
  return <WebView style={{ flex: 1 }} url="https://example.com/help" />;
}
```

A web view needs a size in its `style`. It is `WKWebView` on iOS, Android's
`WebView`, and an `<iframe>` on the web.

For a page that is not yours, such as an article or a sign-in, use
[WebBrowser](/modules/web-browser): it is the user's own browser, with their
passwords. Google and others refuse sign-ins inside a web view.

## Setup

None for `https://` pages. Both systems block `http://` pages, which then arrive at
`onFailed` as `insecure`.

## Talk to the page

In the page, `crosstive.postMessage(value)` sends anything JSON can hold to the
app, and `postMessage` on the view's `ref` sends a value back, which arrives as a
`message` event:

```tsx
import { WebView, type WebViewHandle } from "@crosstive/web-views";
import { useRef } from "react";

const page = `<!doctype html>
<meta name="viewport" content="width=device-width">
<button>Add to cart</button>
<script>
  const button = document.querySelector("button");
  button.onclick = () => crosstive.postMessage({ add: "tea" });
  addEventListener("message", ({ data }) => {
    button.textContent = "In the cart: " + data.count;
  });
</script>`;

export function Product({ add }: { add: (item: string) => number }) {
  const view = useRef<WebViewHandle>(null);

  return (
    <WebView
      ref={view}
      style={{ height: 200 }}
      html={page}
      onMessageReceived={({ data }) => {
        const { add: item } = data as { add: string };
        view.current?.postMessage({ count: add(item) });
      }}
    />
  );
}
```

Messages go only between the app and the site of `url`, or the page from `html`. To
talk to more sites, name them in `messageOrigins`. `origin` in `onMessageReceived` says
which one it was. Check the value like any other input. A message from before the page
is loaded waits for it, and is dropped when `url` led to another site.

**On the web**, a page from `url` has no `crosstive`, because a browser does not let
an app reach into another site. Such a page sends its message to the window around
it, and this line works everywhere:

```js
(window.crosstive ?? window.parent).postMessage({ add: "tea" }, "*");
```

A page made for `react-native-webview` calls `window.ReactNativeWebView`, always
with a string. Give it that name with `script`:

```tsx
import { WebView } from "@crosstive/web-views";

export function OldShop() {
  return (
    <WebView
      style={{ flex: 1 }}
      url="https://shop.example.com"
      script="window.ReactNativeWebView = window.crosstive"
      onMessageReceived={({ data }) => console.log(JSON.parse(String(data)))}
    />
  );
}
```

`script` runs before the page's own scripts. To run something later, call
`runScript` on the `ref`.

`javaScript={false}` stops the page's own scripts. On Android and the web it also
stops `script`, `runScript`, and `onSized`.

## Links

Links to other apps, such as `mailto:`, `tel:`, or a payment app, never open in the
view. They arrive at `onLinkLeft`, and `WebViews.openLink` opens the app they are
for. It also reads the `intent:` links of Android, with their fallback:

```tsx
import { WebView, WebViews } from "@crosstive/web-views";

export function Checkout({ url }: { url: string }) {
  return (
    <WebView
      style={{ flex: 1 }}
      url={url}
      onLinkLeft={async (link) => {
        const opened = await WebViews.openLink(link.url);
        if (!opened) console.log("No app for", link.url);
      }}
    />
  );
}
```

- **Only your site**: `opens={["https://*.example.com"]}` keeps the user on these
  sites and the one of `url`. Links to others also go to `onLinkLeft`, with the
  reason `site`, and `openLink` shows them in the browser. Android does not tell the
  view about a form that is sent with `POST`, so such a form can still lead to another
  site there.
- **New windows**: a link with `target="_blank"` opens in the same view. With
  `opensWindows={false}` it goes to `onLinkLeft` with the reason `window`. On the
  web it always opens a new tab.
- **On the web** the browser follows links in the page itself: `onLinkLeft` is not sent
  and `opens` does nothing. `openLink` returns `true` once the browser was asked, because a
  browser does not tell whether something opened.

## Loading, going back, and errors

`onChanged` tells everything a toolbar shows, whenever some of it changes:

```tsx
import {
  type WebPage,
  WebView,
  type WebViewHandle,
} from "@crosstive/web-views";
import { useRef, useState } from "react";
import { Button, Text, View } from "react-native";

export function Browser({ url }: { url: string }) {
  const view = useRef<WebViewHandle>(null);
  const [page, setPage] = useState<WebPage>();
  const [failed, setFailed] = useState<string>();

  return (
    <View style={{ flex: 1 }}>
      <Text>{page?.loading ? "Loading" : page?.title}</Text>
      <Button
        title="Back"
        disabled={!page?.canGoBack}
        onPress={() => view.current?.goBack()}
      />
      {failed !== undefined && (
        <Button title="Try again" onPress={() => view.current?.reload()} />
      )}
      <WebView
        ref={view}
        style={{ flex: 1 }}
        url={url}
        goesBack
        pullToRefresh
        onChanged={(next) => {
          setPage(next);
          // Going back can show the page before without loading it.
          setFailed((address) =>
            next.loading || next.url !== address ? undefined : address,
          );
        }}
        onFailed={({ reason, url }) => reason !== "http" && setFailed(url)}
      />
    </View>
  );
}
```

- `goesBack` lets the system's own way back, the swipe on iOS and the back gesture
  or button on Android, go through the pages first. The swipe does not reach a page
  from `html`, but `goBack` does.
- After `onFailed` the view is empty, so show your own words over it until `onChanged`
  tells of another `url` or a new load. With the reason `http` the server did answer,
  and the view shows its page.
- `stopped` means the system ended the page to save memory. `reload` starts it
  again.

A browser tells an app nothing of this about a page of another site, so on the web
only `onLoaded` arrives, also for a page that did not load. `onFailed` arrives there
only when `url` is not a web address.

## As high as its page

`onSized` tells the height of the page, for HTML in the middle of a screen:

```tsx
import { WebView } from "@crosstive/web-views";
import { useState } from "react";

export function Article({ html }: { html: string }) {
  const [height, setHeight] = useState(1);

  return (
    <WebView
      style={{ height }}
      html={`<meta name="viewport" content="width=device-width">${html}`}
      scrolls={false}
      transparent
      onSized={(size) => setHeight(size.height)}
    />
  );
}
```

Without the `viewport` line, phones lay a page out as wide as a desktop. On the web,
`onSized` arrives only for a page from `html`.

A page from `html` can keep nothing on the device. When it needs the cookies or the
storage of your site, set `baseUrl` to its address, and put only HTML you trust in
it. On the web such a page still keeps nothing.

## Sign the user in

Cookies are the usual way to bring a session into the page. Set them before the
view loads, and delete them when the user signs out:

```tsx
import { WebView, WebViews } from "@crosstive/web-views";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

export function Account({ session }: { session: string }) {
  const [ready, setReady] = useState(Platform.OS === "web");

  useEffect(() => {
    if (Platform.OS === "web") return;
    WebViews.setCookie("https://example.com", {
      name: "session",
      value: session,
      secure: true,
      httpOnly: true,
    }).then(() => setReady(true));
  }, [session]);

  return ready ? (
    <WebView style={{ flex: 1 }} url="https://example.com/account" />
  ) : null;
}

export async function signOut() {
  if (Platform.OS !== "web") await WebViews.clearData();
}
```

On the web the page uses the browser's cookies, which the app cannot reach.

- `headers` go with the first request only, so a token there does not reach the
  page's own requests.
- `keepsData={false}` keeps nothing after the view is gone, and starts without what
  other views kept. Android needs a WebView from 2024 or later for it: with an older
  one the page does not load, and `onFailed` says why.

## Camera, microphone, and location

A page gets them only when `allows` names them, and after the user allowed the app
to use them. The app declares the permission in `crosstive.json`:

```json
{
  "ios": {
    "infoPlist": {
      "NSCameraUsageDescription": "Lets the page scan your card."
    }
  },
  "android": {
    "permissions": ["android.permission.CAMERA"]
  }
}
```

```tsx
import { WebView } from "@crosstive/web-views";

export function Scan() {
  return (
    <WebView
      style={{ flex: 1 }}
      url="https://example.com/scan"
      allows={["camera"]}
    />
  );
}
```

| `allows`       | iOS                                   | Android                                                                       |
| -------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| `"camera"`     | `NSCameraUsageDescription`            | `android.permission.CAMERA`                                                   |
| `"microphone"` | `NSMicrophoneUsageDescription`        | `android.permission.RECORD_AUDIO`, `android.permission.MODIFY_AUDIO_SETTINGS` |
| `"location"`   | `NSLocationWhenInUseUsageDescription` | `android.permission.ACCESS_COARSE_LOCATION`                                   |

Before iOS 27 the system asks the user about the location itself, also when `allows`
does not name it.

Choosing a file or a photo for the page needs no setup on Android. On iOS its menu
also offers the camera, so set `NSCameraUsageDescription` when a page takes photos.

## Downloads

A file the page offers arrives at `onDownloadStarted`. Save it with
[Transfer](/modules/transfer). In a browser, the browser saves it:

```tsx
import { FileSystem } from "@crosstive/file-system";
import { Transfer } from "@crosstive/transfer";
import { WebView } from "@crosstive/web-views";

export function Invoices() {
  return (
    <WebView
      style={{ flex: 1 }}
      url="https://example.com/invoices"
      onDownloadStarted={async ({ url, fileName }) => {
        const to =
          FileSystem.documentDirectory() + encodeURIComponent(fileName);
        const file = await Transfer.download(fileName, url, to);
        console.log("Saved", file.uri);
      }}
    />
  );
}
```

```bash
npx crosstive add transfer file-system
```

A file behind a sign-in needs its cookies: read them with `WebViews.cookies(url)`
and send them as the `Cookie` header. Files a page makes itself, with a `blob:`
address, cannot be saved this way.

## Find a mistake in the page

In a debug build, Safari's **Develop** menu and Chrome's `chrome://inspect` open the
page's console. `inspectable` turns that on or off in any build.
