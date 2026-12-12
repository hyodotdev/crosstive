# AppleAuthentication Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to AppleAuthentication.

- **`null` means the user closed the sheet**, also when no Apple account is
  signed in on the device and the user leaves the system's own message.
- **Apple TV uses the same code.** Signing in is not checked there.
