# WebViews Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to WebViews.

- **One script, three copies.** `ios/PageScripts.swift`, `android/PageScripts.kt`, and
  `web/page.ts` give a page `crosstive.postMessage` and report its height. Change all
  of them. So do `Site.swift`, `Site.kt`, and `site.ts`, which read `opens` and
  `messageOrigins`.
- **Messages are checked where they arrive**, by the origin the browser names, never by
  what the page says. A frame without an origin is refused.
- **Commands wait for the first page.** `runScript` and `postMessage` from before it
  are kept until it is loaded.
- **`onFailed` leaves the view empty on every platform.** iOS would keep the page
  before, and Android would show a page of its own.
- **`openLink` opens what a page chose**, so an `intent:` link may name no component,
  no selector, and no flags, and must be browsable.
- **Android's `WebView` is destroyed in `close()`**, not when it leaves the window: a
  screen under another one keeps its page.
- **The way back is taken before the screen's own.** On iOS the swipes of every view
  around the page wait for the page's to fail. Up to Android 15 the button is a key,
  which React Native's activity handles before any `OnBackPressedCallback`, so the view
  also listens for the key.
- **WebKit neither reloads a page from `html` nor goes back to it**, so the view loads
  it again itself.
- **`keepsData: false` fails without profiles** instead of keeping data against the
  app's wish.
- **On the web** a page from `html` is sandboxed without `allow-same-origin`, so it
  cannot reach what the app keeps in the browser.
