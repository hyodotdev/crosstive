# Nfc Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Nfc.

- **`NFCTagReaderSession` for everything on iOS**, also for plain records, so an app
  needs one entitlement value, `TAG`. The App Store refuses `NDEF`.
- **FeliCa on iOS needs its systems in Info.plist.** Asking for it without them
  ends the session at once, so `Reader` asks only when the app lists some.
- **Reader mode on Android** keeps the system from opening another app for the
  tag, and from playing its own sound in the middle of a write.
- **A tag has one connection at a time on Android**, so `describe` and `write` close
  theirs, and `send` keeps its own.
- **Verify** with a tag on real devices. No simulator, emulator, or test browser has
  a reader; there the suite checks what such a device answers.
