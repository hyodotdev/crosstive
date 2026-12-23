# LiveActivities Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to LiveActivities.

- **`ios-extension/` draws, the app only hands over data.** The system starts the
  extension by itself; it reaches neither the network nor the app's files.
  `ios/CrosstiveActivity.swift` is compiled into both, and iOS matches the two by
  the name of the type.
- **The fields of `ContentState` are a contract with servers**, whose pushes carry
  them, and with live activities that run while the app updates. Add optional
  fields only. Times are numbers, because a `Date` in a push counts from 2001.
- **The system knows which ones run**, on both platforms. Never keep a list: the
  app may start again while they show.
- **Without a width, a running time in the Dynamic Island takes all the room.**
- **Android counts a time that ran out below zero**, so the module takes it off,
  as long as the process lives.
- **`check` has the same rules in Swift and Kotlin**; change both together.
- **Verify:** start one, lock the device, and look at the Lock Screen, the Dynamic
  Island in its three sizes, and Android's status bar. Swipe it away and check
  that `removed` fires, and that `end` does not make it fire.
