# KeepAwake Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to KeepAwake.

- **One owner of the screen state per platform**, changed on one thread: the
  main actor on iOS and tvOS, the main thread on Android, and a queue of calls
  on the web. The tags keep insertion order.
- **The module turns off only what it turned on.** iOS writes the idle timer
  only while tags change, never while none is active; Android clears the flag only on windows it
  flagged itself; the web releases only its own lock.
- **Android re-applies the flag** from its own `ActivityLifecycleCallbacks`
  (started and resumed), because `Crosstive` reports only the current
  activity, and the flag belongs to one window.
- **A reload deactivates every tag** through `javaScriptStopped()`. On the web
  a reload is a page load, which releases the lock.
- **Verify:** the conformance suite checks the tag set on every platform; the
  web case needs a visible page with the Screen Wake Lock API. Whether the
  screen really stays on is checked by hand on a device: activate, then wait
  past the auto-lock time.
