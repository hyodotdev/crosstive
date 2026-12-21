# NaverLogin Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to NaverLogin.

- **Naver's SDK 6** on both platforms: `NidThirdPartyLogin` (Swift package) and
  `com.navercorp.nid:oauth`. It signs in with PKCE, so there is no client
  secret, and it issues no refresh token, so the spec has none.
- **The SDK reads no configuration itself.** The module reads `NidClientID`
  from `Info.plist` and the string resource `naver_client_id`, and passes the
  app's display name as the name the Naver app shows.
- **The iOS URL scheme is `nidlogin.<bundle identifier>`**, fixed by the SDK.
  `crosstive-module.json` declares it as `nidlogin.$(PRODUCT_BUNDLE_IDENTIFIER)`,
  which Xcode fills in when it builds `Info.plist`. Android's return address,
  `nidlogin://<applicationId>/oauth2redirect`, is in the SDK's own manifest.
- **iOS chooses the Naver app or the web page itself** and tells the SDK, so
  it knows which one is open. The Naver app answers only with a URL: when the
  app comes back to the front without one for a second, the sign-in resolves
  `null`. The web page is used when the scheme above is not registered. From
  iOS 27, where `canOpenURL` is deprecated, the module passes
  `appPreferredWithInAppBrowserFallback` and the SDK checks for the Naver app,
  so a return to the front during the web page also resolves `null`.
- **A sign-out sets a flag** (`UserDefaults`, `SharedPreferences`) that makes
  the next web sign-in send `prompt=login`. Naver's page keeps its session
  cookie, and would otherwise sign the last account in again.
- **Both scopes, `profile` and `openid`, are always requested**, so `idToken`
  is set.
- **Android waits for the SDK's store.** It reports a sign-in before
  `getAccessToken()` shows the new token; `signIn` waits up to a second for it
  to read `getExpiresAt()`, which is in seconds.
- **Verify:** signing in needs a Naver account and a registered client ID, so
  the conformance cases carry `needs`.
