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
  are kept until it is loaded. A message is checked when it is sent, not when it is
  kept: the page may have led to another site.
- **Android reports a page as finished also when a link or a download stopped it**, so
  the view ignores the finish of an address it did not go to.
- **After the system ended a page on Android** the whole web view is gone, and only
  `reload` or another page makes a new one. `SwipeRefreshLayout` lays out only its first
  child, so it is made anew too.
- **`onFailed` leaves the view empty on every platform.** iOS would keep the page
  before, and Android would show a page of its own. The page before can still be there,
  hidden: always on iOS, and on Android after a bad certificate. `goBack` then shows it.
- **`clearData` waits two seconds at most for the memory of the pages.** It is the only
  kind WebKit asks its web processes about, and one that sleeps, such as an ad's in the
  full suite on a simulator, never answers. Everything on disk is gone before.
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
  cannot reach what the app keeps in the browser. It talks through a `MessagePort`,
  which ends with it, because a page the user goes to from it has the same frame and
  no origin either.
