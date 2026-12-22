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
