# @crosstive/web-views

Web pages inside a React Native app, with messages both ways: `WKWebView` on iOS,
Android's `WebView`, and an `<iframe>` on the web.

**Works on:** iOS, Android, Web (part of it).

```tsx
import { WebView, WebViews } from "@crosstive/web-views";

export function Shop() {
  return (
    <WebView
      style={{ flex: 1 }}
      url="https://shop.example.com"
      onMessageReceived={({ data }) => console.log("The page says", data)}
      onLinkLeft={({ url }) => WebViews.openLink(url)}
    />
  );
}
```

In the page, `crosstive.postMessage({ any: "value" })` sends a message to the app.

## Install

```bash
npx crosstive add web-views
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/web-views). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/web-views/generated/reference.md),
which is generated from the module's Rust spec.
