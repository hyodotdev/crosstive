# Passkeys Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Passkeys.

- **Options and answers are `Json`**, the standard's own form, because server
  libraries read and write it. A record would lose what a later version adds.
- **Swift reads the options itself**: Apple has no parser for the JSON form. Add a
  field there when the standard's options gain one that iOS supports.
- **Verify** on the web with Chromium's virtual authenticator. iOS and Android
  need a website that names the app.
