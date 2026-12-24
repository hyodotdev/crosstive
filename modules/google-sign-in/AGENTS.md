# GoogleSignIn Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to GoogleSignIn.

- **iOS uses no Google SDK**, because it clashes with Firebase's Google
  utilities. `ASWebAuthenticationSession` runs the OAuth 2.0 authorization-code
  flow with PKCE; an iOS client has no secret. The callback scheme is the
  reversed client ID, which the session takes directly, so no URL scheme is
  registered.
- **`audience` carries `GIDServerClientID`** on both the authorization and the
  token request, as Google's own iOS SDK sends its `serverClientID`. Google does
  not document the parameter.
- **`prompt=select_account` is always sent on iOS.** Without it Google returns
  at once when Safari holds one account, and `signOut` would have nothing to
  undo.
- **`revoke` keeps one thing per platform.** iOS posts the refresh token of the
  last sign-in to Google's revoke endpoint, so it is kept in the Keychain.
  Android's `revokeAccess` names an account, so its email address is kept; a
  revoked ID token gives no other handle.
- **`id` is the token's `sub` on both platforms.** Android's credential names
  the account by its email address, which can change.
- **Android reports a misconfigured console as a cancel**, which reaches
  JavaScript as `null`. Its message is `[16] Account reauth failed`; the
  library gives no way to tell it from the user closing the sheet.
- **Verify** on a device with a real Google account: the conformance case
  needs `google-account`. The token's `aud` and `nonce` are checked by decoding
  `idToken` by hand; no suite step reads them.
- **`googleid` stays at 1.2.0** while React Native's Kotlin is 2.2: 1.2.1 was
  built with Kotlin 2.4, which that compiler cannot read.
