# Diagnostics Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Diagnostics.

- **It sends nothing.** A service is the app's choice; do not add an address here.
- **The module starts at launch**: MetricKit hands over what it has once, and a crash
  handler sees only what comes after it.
- **Reports are stored until `remove`**, because each system tells them once or forgets
  them by itself.
- **iOS** uses `MetricManager` from iOS 27 on and `MXMetricManager` before. A type of the
  module may not have the name of one in MetricKit without its module name in front.
- **Android** gives no exception for a Java crash, so `CrashWatcher` stores it, and passes
  it on to the handler before. `ProcessExits` skips the system's note of the same crash.
- **`REASON_LOW_MEMORY` of an app in the background is no problem** and is left out, like
  every other normal end.
- **`Tombstone`** reads the few fields it needs from Android's own description of the
  format, which only gets new fields.
- **Verify:** `adb shell am crash <app>` for an exception, `adb shell am hang` or a blocked
  main thread for a freeze, and `kill -11` through `run-as` in a debug build for native
  code. iOS reports need an iPhone, without the debugger.
