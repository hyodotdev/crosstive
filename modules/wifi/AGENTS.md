# Wifi Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Wifi.

- **`save` and `join` are different systems on Android.** `save` opens a screen of the
  settings app, and the network belongs to the user. `join` is a request that lasts
  until `leave`, and only this app is on the network.
- **iOS says that joining worked also when it did not**, so `join` compares the name of
  the current network afterwards.
- **iOS stops the app for a password of the wrong length.** Check it before.
- **The name of a network is a location.** Android gives it only to a callback with
  `FLAG_INCLUDE_LOCATION_INFO` since Android 12.
- **Verify:** the emulator is on `AndroidWifi`, an open network that `join` finds. The iOS
  simulator has no Wi-Fi.
