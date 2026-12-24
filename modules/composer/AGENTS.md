# Composer Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Composer.

- **No web and no Apple TV.** The spec leaves them out, so every member rejects
  with `unavailable` there; there is no `web/` implementation.
- **Attachments are checked first**, before `unavailable` and `busy`, so a wrong
  file fails the same way on a device that sends nothing.
- **Android mail without files is a `mailto:` link** (RFC 6068), which every mail
  app reads. Files and HTML need `ACTION_SEND`, which chat apps answer too, so a
  `mailto:` selector limits it to apps that write email.
- **Android does not say when the user is done.** An activity result comes at
  once from an app that opens in its own task, so `show` waits until this
  activity resumes, gets the focus back in split screen, or is destroyed, and
  returns `unknown`.
- **`ComposerFileProvider` serves copies.** Only
  `cache/crosstive-composer/<message>/<index>/<name>`, read-only. The other app
  may read late, so the next message removes the previous copies.
- **The manifest's `<queries>`** let the module see mail and message apps on
  Android 11 and later. Without them `canSendMail` is always `false`.
- **iOS settles when the screen goes without a delegate call.** The controller
  owns its delegate, whose `deinit` answers `cancelled`.
- **Verify:** the suite checks attachments without a person. The cases with
  `needs` require a device that sends nothing, or someone to close the screen.
