# BackgroundLocation Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to BackgroundLocation.

- **A module of its own**, apart from Location: its permissions, background mode,
  and service bring review questions of both stores, which an app that shows a
  position must not get.
- **iOS starts the app for an event**, so the module sets `startsAtLaunch` and
  takes up its location manager and monitor while the app launches.
- **Areas on iOS** use `CLMonitor` from iOS 17 on, and regions before.
- **Areas on Android** are the geofences of Google Play services. A device that
  has none, or whose user turned off Google's location accuracy, gets the
  platform's proximity alerts, which look only every half an hour in the
  background. A restart ends both, after which `RestartReceiver` adds them again. A
  forced stop ends them too, and the next launch adds them: every `PendingIntent`,
  the one of the geofences and those of the alerts, is gone then. Adding an area
  again reports `entered` again, so nothing else may count as lost.
- **Tracking on Android** is a foreground service that always shows its notification
  first, since Android ends an app whose service does not. When it cannot go on, it
  clears the stored plan, so that `isTracking()` tells the truth.
- **Events wait for JavaScript** (`Broadcast(waits: true)`): the event is what
  started it.
- **Verify** with a moving position: `xcrun simctl location <device> start`
  with waypoints, and `adb emu geo fix <longitude> <latitude>`.
