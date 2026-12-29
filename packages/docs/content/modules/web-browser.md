---
title: WebBrowser
description: Web pages over the app and web sign-ins that return to it, with SFSafariViewController and ASWebAuthenticationSession on iOS, Custom Tabs and Auth Tab on Android, and a tab or popup on the web.
generated: api web-browser
---

```bash
npx crosstive add web-browser
```

```ts
import { WebBrowser } from "@crosstive/web-browser";

await WebBrowser.open("https://example.com/terms");
// The user closed the page.

const returned = await WebBrowser.authenticate(
  "https://auth.example.com/authorize?client_id=...",
  "myapp://auth",
);
// "myapp://auth?code=...&state=...", or null when the user closed the page
```

The page runs in the system's browser, not a web view: the app cannot read or
change it, and the user sees the real address and the browser's own password
autofill.

## Setup

`open` needs nothing. For `authenticate`, the redirect decides the setup:

| Redirect                         | iOS                                                 | Android                                                                              | Web                                 |
| -------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------- |
| A scheme of the app, `myapp://…` | Nothing                                             | `"scheme": ["myapp"]` in `crosstive.json`, used when the browser has no Auth Tab     | Not possible; use a page of the app |
| `https://` on a domain you own   | iOS 17.4 or later, and the `webcredentials:` domain | A browser with Auth Tab, such as Chrome 137 or later, and a Digital Asset Links file | A page on the app's own origin      |

For a custom scheme, add it once and build the app again:

```json
{
  "scheme": ["myapp"]
}
```

On iOS the sign-in sheet catches the redirect itself, and on Android Auth Tab
does; the scheme is only how the redirect reaches the app on Android browsers
without Auth Tab. Use a scheme only your app uses, such as your bundle ID
reversed.

For an `https://` redirect such as `https://example.com/auth`:

- **iOS** needs the associated domain with the `webcredentials` service, and
  an `apple-app-site-association` file on that domain that lists the app:

  ```json
  {
    "ios": {
      "entitlements": {
        "com.apple.developer.associated-domains": ["webcredentials:example.com"]
      }
    }
  }
  ```

  Below iOS 17.4, `authenticate` rejects an `https://` redirect with
  `invalid-input`.

- **Android** checks `https://example.com/.well-known/assetlinks.json`, which
  must name the app's package and the SHA-256 of each certificate it is signed
  with. Without Auth Tab in the browser, `authenticate` rejects with `failed`.
- **The web** needs the redirect on the same origin as the app; another origin
  rejects with `invalid-input`.

## Show a page

`open` resolves when the user closes the page. Call it from a press handler:
the web blocks a new tab that no tap started.

```tsx
import { WebBrowser, WebBrowserError } from "@crosstive/web-browser";
import { Alert, Button, Platform } from "react-native";

export function TermsLink() {
  const showTerms = async () => {
    try {
      await WebBrowser.open("https://example.com/terms", {
        toolbarColor: "#1E6FD9",
        controlsColorIOS: "#FFFFFF",
        presentationIOS: "full-screen",
      });
      // The user closed the page; on the web, the tab opened.
    } catch (error) {
      if (!(error instanceof WebBrowserError)) throw error;
      if (error.code === "busy") return; // a page is already open
      Alert.alert(
        error.code === "unavailable"
          ? "No browser can show this page"
          : "Could not open the page",
      );
    }
  };
  if (Platform.isTV) return null; // Apple TV has no browser
  return <Button title="Terms of service" onPress={showTerms} />;
}
```

`BrowserOptions` changes how the page looks; every field is optional:

- `toolbarColor` colors the bars on iOS below 26 and on Android, and
  `controlsColorIOS` the buttons on iOS below 26, as `#RRGGBB`. iOS 26 draws the
  bars as glass and ignores both. Another form rejects with `invalid-input`.
- `readerModeIOS` shows Safari's Reader at once on iOS when the page has it.
- `barCollapsing` shrinks the bars while the page scrolls, on iOS and Android.
- `showTitleAndroid` shows the page's title above its address on Android.
- `presentationIOS` is `"sheet"`, which the user can pull down, or
  `"full-screen"`, on iOS.

### Load faster on Android

`warmUpAndroid` starts the browser before the user taps, and loads the page
ahead when you pass it. The next `open` uses that work.

```tsx
import { WebBrowser } from "@crosstive/web-browser";
import { useEffect } from "react";
import { Platform } from "react-native";

export function useWarmTerms() {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    // Only a speed-up: a failure leaves `open` as it was.
    WebBrowser.warmUpAndroid("https://example.com/terms").catch(() => {});
  }, []);
}
```

The browser stays ready until that page closes or JavaScript reloads.

### Close the page from the app

`dismiss` closes the page `open` shows, for example when a payment page sends
the app a link, and ends a running `authenticate`, which then returns `null`.
It does nothing when neither is open.

```tsx
import { WebBrowser } from "@crosstive/web-browser";
import { useEffect } from "react";
import { Linking, Platform } from "react-native";

export function useClosePageOnReturn() {
  useEffect(() => {
    const subscription = Linking.addEventListener("url", () => {
      if (Platform.OS === "ios" || Platform.OS === "android") {
        WebBrowser.dismiss().catch(() => {});
      }
    });
    return () => subscription.remove();
  }, []);
}
```

Android cannot close a Custom Tab or an Auth Tab. `dismiss` brings the app's
screen back in front of it instead, which Android 15 and later can refuse while the browser is
on top; then `dismiss` rejects with `failed` and the page stays until the user
leaves it.

## Sign in with OAuth

`authenticate` opens the provider's sign-in page and resolves with the URL it
redirected to, query included. Run the authorization-code flow with PKCE:
the app makes a secret verifier, sends only its hash, and the server exchanges
the returned code with the verifier and the client secret, which never ships in
the app.

This example also uses [Crypto](/modules/crypto).

```bash
npx crosstive add crypto
```

```ts
import { Crypto } from "@crosstive/crypto";
import { WebBrowser, WebBrowserError } from "@crosstive/web-browser";
import { Platform } from "react-native";

const CLIENT_ID = "<your client id>";
const AUTHORIZE = "https://auth.example.com/oauth2/authorize";
// A page of the app on the web; the app's scheme elsewhere.
const REDIRECT =
  Platform.OS === "web" ? "https://app.example.com/auth" : "myapp://auth";

const DIGITS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Base64 for URLs, without padding. */
function base64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const three =
      (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const four = [18, 12, 6, 0].map((shift) => DIGITS[(three >> shift) & 63]);
    text += four.slice(0, bytes.length - i + 1).join("");
  }
  return text;
}

function queryOf(url: string): Record<string, string> {
  const query = url.split("#")[0].split("?")[1] ?? "";
  const pairs = query
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const [key, value = ""] = pair
        .split("=")
        .map((part) => decodeURIComponent(part.replace(/\+/g, " ")));
      return [key, value] as const;
    });
  return Object.fromEntries(pairs);
}

/** Returns whether the user is signed in; false when they closed the page. */
export async function signIn(): Promise<boolean> {
  const verifier = base64Url(Crypto.randomBytes(32));
  const state = base64Url(Crypto.randomBytes(16));
  const fields = {
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    scope: "openid profile email",
    code_challenge: base64Url(Crypto.digest("sha256", verifier)),
    code_challenge_method: "S256",
    state,
  };
  const query = Object.entries(fields)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");

  let returned: string | null;
  try {
    returned = await WebBrowser.authenticate(
      `${AUTHORIZE}?${query}`,
      REDIRECT,
      {
        ephemeral: false,
      },
    );
  } catch (error) {
    if (error instanceof WebBrowserError && error.code === "busy") return false;
    throw error;
  }
  if (returned === null) return false; // the user closed the page

  const answer = queryOf(returned);
  // Another site could send the app to the redirect; only this request's state counts.
  if (answer.state !== state)
    throw new Error("The sign-in answer is not for this request.");
  if (answer.error === "access_denied") return false;
  if (answer.error || !answer.code)
    throw new Error(answer.error ?? "No code came back.");

  const response = await fetch("https://api.example.com/auth/exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: answer.code,
      verifier,
      redirectUri: REDIRECT,
    }),
  });
  if (!response.ok)
    throw new Error(`The server refused the sign-in: ${response.status}`);
  return true;
}
```

The server sends the code to the provider's token endpoint, with the same
`redirect_uri`, and keeps the tokens or starts its own session:

```ts
// On your server, never in the app.
async function exchange(code: string, verifier: string, redirectUri: string) {
  const response = await fetch("https://auth.example.com/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      client_id: "<your client id>",
      client_secret: "<your client secret>",
    }),
  });
  if (!response.ok) throw new Error(`Token request failed: ${response.status}`);
  return response.json();
}
```

Register the redirect, exactly as the app sends it, in the provider's console:
`myapp://auth` for iOS and Android, and the web page for the web.

### Prefer a sign-in module when there is one

A dedicated module signs in with the platform's own screen instead of a web
page:

- [Sign in with Apple](/modules/apple-authentication) shows Apple's sheet, and
  App Review expects it when the app offers other social sign-ins.
- [Google](/modules/google-sign-in) uses Credential Manager on Android, which
  lists the accounts on the device.
- [Kakao](/modules/kakao-login) and [Naver](/modules/naver-login) open their
  apps when installed.

Use `authenticate` for other providers and for your own OAuth server.

### Cookies and `ephemeral`

Whether the user is already signed in on the page depends on which cookies it
gets:

| Platform | `open`                                                  | `authenticate`                               | `ephemeral: true`                                                 |
| -------- | ------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| iOS      | The app's own cookies, kept between pages; not Safari's | Safari's cookies, after an alert to the user | No cookies in or out, and no alert                                |
| Android  | The browser's cookies                                   | The browser's cookies                        | No cookies in or out, where the browser supports it; else ignored |
| Web      | The browser's cookies, in a new tab                     | The browser's cookies, in a popup            | Ignored                                                           |

On iOS, without `ephemeral`, the system asks "“App” Wants to Use
“example.com” to Sign In" first; tapping Cancel resolves `null`. Use
`ephemeral: true` to let the user pick another account, and leave it off to
reuse a session the user already has in Safari.

## Errors

| Code            | When                                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `busy`          | A page or a sign-in is already open, or the app is in the background                                                                                 |
| `invalid-input` | The page is not `http`/`https`, the redirect is `http`, the redirect cannot work on this platform, or a color is not `#RRGGBB`; `message` says which |
| `unavailable`   | No browser can show the page, or the web blocked the tab or popup; also a member the platform lacks                                                  |
| `failed`        | The system reported an error, or Android could not hand back the redirect or bring the app back                                                      |

`failed` carries the system's message in `message`.

## Platform notes

- **iOS shows `SFSafariViewController`** for `open` and
  `ASWebAuthenticationSession` for `authenticate`. Pulling the sheet down
  closes the page like Done.
- **Android uses a Custom Tab** of the default browser when it supports them,
  and otherwise opens the page in that browser. With no browser at all,
  `open` rejects with `unavailable`. `open` resolves when the user is back in
  the app, by Close, Back, or switching to it.
- **Android signs in with Auth Tab** when the default browser has it, which
  returns the redirect without the app registering it. Otherwise the redirect
  must reach the app as a link, so the scheme must be in `crosstive.json`;
  without it `authenticate` rejects with `failed` and says which scheme to add.
- **Android loses a sign-in's answer** if the system closes the app's screen
  while the sign-in page is open, and rejects with `failed`.
- **The web opens a new tab for `open`** and resolves at once. It opens a
  popup for `authenticate` and resolves when the popup reaches the redirect, or
  `null` when the user closes it. When the redirect page is the app itself, the
  app's copy in the popup hands the URL back and closes the popup. A static
  redirect page on the same origin is read directly; if the provider's page
  isolates the popup, the static page must post its URL:

  ```html
  <script>
    new BroadcastChannel("crosstive-web-browser").postMessage({
      url: location.href,
    });
    window.close();
  </script>
  ```

- **`dismiss` and `warmUpAndroid`** reject with `unavailable` where they do not
  run: `dismiss` on the web, `warmUpAndroid` on iOS and the web.
- **A JavaScript reload** closes the page on iOS and cancels the sign-in, and
  stops waiting for the page on Android.
- **On Apple TV** every member rejects with `unavailable`.
