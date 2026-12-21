# WebBrowser Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to WebBrowser.

- **One page at a time on every platform.** `open` and `authenticate` share
  one slot, so either fails with `busy` while the other runs.
- **iOS checks the scheme before `SFSafariViewController`**, which raises an
  Objective-C exception, and stops the app, for anything but `http` and
  `https`.
- **iOS tints the bars below iOS 26 only.** `preferredBarTintColor` and
  `preferredControlTintColor` are deprecated in iOS 26, whose bars are glass.
  A color is still checked on every version, so a bad one rejects with
  `invalid-option` everywhere.
- **iOS `open` resolves once the page is gone**, not when Safari reports Done:
  Apple documents that the page closes itself upon
  `safariViewControllerDidFinish`, and an `open` right after it would find the
  old page still on screen.
- **iOS `open` also resolves when the app takes the page away**, by
  dismissing a controller under it, which calls no Safari delegate: the page
  reads `presentingViewController` after `viewDidDisappear`, and `dismiss`
  finishes a page that is already gone. A presentation UIKit refuses is
  `busy`.
- **iOS `https` redirects need iOS 17.4** (`ASWebAuthenticationSession.Callback`).
  The older initializer takes a scheme only, so an `https` redirect fails with
  `invalid-url` there.
- **`dismiss` also ends `authenticate`**, which returns `null`: iOS cancels
  the session.
- **Android has no close event for a Custom Tab.** `open` resolves when an
  activity of the app resumes after the one that opened the page paused.
  `dismiss` starts the opener's activity with `CLEAR_TOP | SINGLE_TOP`, which
  finishes a Custom Tab or Auth Tab above it (Auth Tab then reports
  `RESULT_CANCELED`), and makes any page end with `null` once the app is back.
  Android 15 and later may refuse that start while another app's activity is
  on top; `dismiss` then fails with `failed` after two seconds.
- **Android Auth Tab** is used when the default browser supports it
  (`CustomTabsClient.isAuthTabSupported`). The launcher is registered on the
  activity's `activityResultRegistry` at call time, as image-picker does,
  because `AuthTabIntent.registerActivityResultLauncher` must run before the
  activity starts. The template's `MainActivity` keeps no saved state, so an
  activity destroyed during the sign-in loses the answer: `failed`.
- **Android without Auth Tab** waits for the redirect through
  `Crosstive.onIntent`, which needs the scheme in `crosstive.json`. Intents
  that arrived before the call are ignored. An `https` redirect cannot work
  there, since the app cannot declare a verified App Link.
- **`warmUpAndroid` keeps the browser's service bound** until the next `open`
  closes or JavaScript reloads, and `open` passes its session to the Custom
  Tab so `mayLaunchUrl` pays off.
- **The web reads the redirect two ways**: polling the popup's location while
  it is on the app's origin, and a `BroadcastChannel` message that the app's
  own copy in the popup sends from `start()`. A provider page that isolates
  itself with `Cross-Origin-Opener-Policy` makes the popup look closed, so a
  closed popup ends the sign-in only once the opener has focus again. The
  redirect page sends its URL and closes at once when it still has an opener
  or the popup's name, even if the waiting tab is suspended. A page that
  cleared both closes only when the waiting page answers its message within
  `ANSWER_MS`; otherwise the stored redirect is stale and `start()` removes it.
- **Verify:** `packages/conformance/suites/web-browser.json` runs URL and color
  checks without a person. `redirect-page` needs the device online and an
  `https` page that redirects to `crosstive-conformance://auth?code=conformance`;
  `page-close` needs a person to close the page.
