# Device Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Device.

- **No Android dependencies.** The biometric prompt is the framework's
  `android.hardware.biometrics.BiometricPrompt`, so the module needs no
  `androidx.biometric` and no `Activity`. That is why API 24–27 report
  `biometrics-unavailable`.
- **`UIDevice` is read on the JavaScript thread.** UIKit documents it as
  main-thread API. Synchronous members run on the JavaScript thread, and
  hopping to the main thread from there can deadlock while the main thread
  waits for JavaScript, so the module reads the values in place. If a read
  ever proves unsafe, cache the values on the main thread instead of
  dispatching to it.
- **What a device run can check** depends on the device: the conformance cases
  for the battery event and for `authenticate` declare a `needs`, and the
  scripts in `apps/example/scripts` arrange what they can. A case nobody
  arranged is reported as `BLOCKED`.
- **Verify:** the device checks in
  [`apps/example`](../../apps/example/README.md) on both platforms.
- **An Apple TV's battery is a true answer, not a stub**: no level, connected to
  power.
