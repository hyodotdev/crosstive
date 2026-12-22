# @crosstive/web-browser

Web pages over the app and web sign-ins that return to it, with the system's
browser: `SFSafariViewController` and `ASWebAuthenticationSession` on iOS,
Custom Tabs and Auth Tab on Android, and a tab or popup on the web.

**Works on:** iOS, Android, Web (part of it).

```ts
import { WebBrowser } from "@crosstive/web-browser";

await WebBrowser.open("https://example.com/terms"); // until the user closes the page

const returned = await WebBrowser.authenticate(
  "https://auth.example.com/authorize?client_id=...",
  "myapp://auth",
);
// "myapp://auth?code=...&state=...", or null when the user closed the page
```

On iOS and Android, `WebBrowser.dismiss()` closes the page or ends a running
sign-in, which then returns `null`.

## Install

```bash
npx crosstive add web-browser
npm install
```

`open` needs no setup. For `authenticate` with a redirect such as
`myapp://auth`, add `"scheme": ["myapp"]` to `crosstive.json`, which Android
needs when the browser has no Auth Tab, then build the app again: `npm run ios`
or `npm run android`. The
[documentation](https://crosstive.hyo.dev/modules/web-browser) covers `https`
redirects, an OAuth sign-in with PKCE, cookies, and platform differences. Every
member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/web-browser/generated/reference.md),
which is generated from the module's Rust spec.
