# WalletPasses Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to WalletPasses.

- **Two members, not one, add a pass.** Apple takes a signed file and Google a signed token, and
  nothing can turn one into the other.
- **Apple's screen does not tell what the user chose,** so the module looks into the library
  after it closed.
- **Google hands its result only to an activity.** `PassActivity` is an empty one below Google's
  screen.
- **No button for Android.** Google's is a picture of its own, which apps take from Google.
- **Verify** with a pass that a certificate signed, and with an issuer account at Google. Without
  them only the refusals can be checked.
