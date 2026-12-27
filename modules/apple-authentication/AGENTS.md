# AppleAuthentication Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to AppleAuthentication.

- **`null` means the user closed the sheet.** With no Apple account on the
  device, iOS shows its own message and then reports `unknown`, the code it also
  gives an app without the entitlement. The two cannot be told apart, so both
  are `failed` with a message that names them.
- **`AppleButton` is `ASAuthorizationAppleIDButton`**, never a drawing of ours:
  App Review checks custom ones. Its title and style are fixed when it is made,
  so a change of either makes another. So does taking `cornerRadius` away: only a
  new button has the standard corners.
- **Apple TV uses the same code.** Signing in is not checked there.
- **Android opens Apple's web page.** Apple gives the name and email only with
  `response_mode=form_post`, and posts only to a registered `https` address, so
  the app's server passes the answer on to `appUrl`. The module makes `state`,
  and checks it and the token's `nonce`. The token's signature is the server's
  to check.
- **`SignInPage.kt` is WebBrowser's `authenticate` for one page.** Fix a problem
  of Auth Tab or Custom Tabs in both. One difference: it takes any browser on
  the device with Auth Tab before a Custom Tab, because Auth Tab hands the
  answer to this app alone, while another app can claim the scheme of an intent.
- **`AppleButton` stays off Android.** Apple gives no control there, and a
  drawing of ours would need its logo.
- **Verify on Android:** the suite checks the options. The way back needs a
  Services ID and a server, or `AUTHORIZE` changed to a page that posts the same
  fields.
