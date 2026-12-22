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
  background. A restart ends both, after which `RestartReceiver` adds them again.
- **Events wait for JavaScript** (`Broadcast(waits: true)`): the event is what
  started it.
- **Verify** with a moving position: `xcrun simctl location <device> start`
  with waypoints, and `adb emu geo fix <longitude> <latitude>`.
