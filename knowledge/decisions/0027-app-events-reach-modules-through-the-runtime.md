# 0027: App events reach modules through the runtime

## Status

Accepted. Approved by Hyo on 2026-12-21, who asked for every native module Petgu uses, which
includes notifications and Firebase Cloud Messaging.

## Context

A module is created the first time JavaScript uses it. That is too late for
three things iOS and Android hand only to the app itself:

- **The tap that started the app.** iOS reports it to the delegate of
  `UNUserNotificationCenter`, which must be set before the app finishes
  launching. A module created later never sees it.
- **The device's push token and silent pushes.** iOS reports them to the app
  delegate: `didRegisterForRemoteNotificationsWithDeviceToken`,
  `didFailToRegisterForRemoteNotificationsWithError`, and
  `didReceiveRemoteNotification`.
- **A tap while the app runs on Android.** It arrives at the activity's
  `onNewIntent`, which a module cannot override.

`UNUserNotificationCenter` has one delegate. A module for local notifications
and a module for Firebase messages both need it, and the one that sets it last
takes it from the other.

Firebase and similar SDKs solve this by replacing methods of the app delegate
at run time. That hides which code receives an event, and two SDKs that do it
depend on the order they load in.

## Decision

1. **The runtime owns these events, and modules subscribe.** On iOS,
   `CrosstiveRuntime` gains `AppEvents`. On Android, `Crosstive` gains
   `intents`. No module sets a system delegate or replaces a method.

2. **`AppEvents` on iOS** is the delegate of `UNUserNotificationCenter` and
   receives what the app delegate forwards:

   | Event                         | What a subscriber gets                               |
   | ----------------------------- | ---------------------------------------------------- |
   | A notification arrives        | The notification; the answers decide how it is shown |
   | The user taps a notification  | The response                                         |
   | The device token is known     | The token, or the error                              |
   | A remote notification arrives | The payload, and a result to report when done        |

   It keeps the newest device token and the newest eight taps, such as the
   one that started the app, so every module created later still receives
   them once. Until 2026-12-22 only the first subscriber received the taps
   from before it; a second module that subscribed later missed them. A notification that arrives
   in the foreground before any module subscribed is shown as a banner with
   its sound.

3. **The app template forwards.** `AppDelegate` starts `AppEvents` in
   `didFinishLaunching` and passes on the three remote-notification
   callbacks. On Android, `MainActivity.onNewIntent` passes the intent to
   `Crosstive`, which also reports the intent each activity starts with. It
   keeps the newest eight intents for every listener that comes later, since
   2026-12-22: before, the first listener took them, and a module created
   after it never saw the intent that started the app.
   `native/` hooks of the app ([0018](0018-app-owned-native-folder.md)) are
   unchanged.

   Since 2026-12-22 the iOS delegates also ask `AppEvents` which interface
   orientations the app supports: `AppDelegate` in
   `application(_:supportedInterfaceOrientationsFor:)`, and `SceneDelegate`
   in `supportedInterfaceOrientations(for:)`, which iOS 27 asks instead. It
   is a question iOS puts only to the app, and the screen-orientation module
   answers it by setting `AppEvents.shared.interfaceOrientationLimit`.

4. **Android needs nothing else.** A module declares its services and
   receivers in its own `android/AndroidManifest.xml`, which the build already
   merges. The system starts them without JavaScript.

5. **Two modules share the work.**
   - `@crosstive/notifications` asks for permission, shows and cancels local
     notifications, manages Android channels, sets the badge, and reports a
     notification that arrived or was tapped, local or remote.
   - `@crosstive/firebase-messaging` returns the Firebase token, reports a
     new one, and reports a data message. It never shows a notification.

## Consequences

- An app that updates Crosstive must build its native projects again; the
  build reports a stale project
  ([0021](0021-build-keeps-native-projects-current.md)).
- An SDK's method replacing must be off where the SDK allows it. The Firebase
  module sets `FirebaseAppDelegateProxyEnabled` to `false` and gives Firebase
  the device token from `AppEvents`.
- A module that needs another app-level event asks for it here. The list
  grows by decision, not by a module reaching into the app.

## Alternatives

- **Create a module when the app starts**, through a flag in
  `crosstive-module.json`. It solves the late start but not the single
  delegate, and it runs module code before the app has a window. The flag
  exists since 2026-12-22 as `startsAtLaunch`
  ([0026](0026-modules-declare-sdk-needs.md)), for a module that must run
  before JavaScript, such as a crash reporter; app events still reach a
  module through the runtime.
- **Let each SDK replace the app delegate's methods.** It needs no template
  change, and it is the behavior this decision removes.
- **One module for local notifications and Firebase.** An app that shows
  local notifications would ship Firebase.
