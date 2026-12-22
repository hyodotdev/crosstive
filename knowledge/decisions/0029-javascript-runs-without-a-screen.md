# 0029: JavaScript runs without a screen

## Status

Proposed. Hyo reviews it with the pull request that adds the first module that
needs it, `@crosstive/background-tasks`.

## Context

iOS and Android start a closed app for work in the background: a scheduled
task, a silent push, a change of location. A module written in Swift and Kotlin
runs then, but the app's JavaScript does not:

- **On iOS** the app template starts React Native when a scene connects. The
  system connects one for some starts in the background, such as a silent push
  to an app that was open before, and does not promise it for any.
- **On Android** React Native starts with the first activity. Without one, it
  also stops JavaScript's timers, unless a headless task runs.

## Decision

1. **The runtime starts JavaScript for a module that asks.** Nothing starts it
   by itself, so an app without such a module behaves as before.
   - On iOS, `AppEvents.shared.startJavaScript()`. The app template sets how.
   - On Android, `Crosstive.withJavaScript { }`, which runs its block while
     JavaScript runs and keeps timers going until the block returns. It uses
     React Native's headless tasks, with one task that `crosstive` registers.

2. **The app has one React Native.** On iOS, `ReactNativeApp` in the app
   template owns it in place of `SceneDelegate`. A scene that connects later
   uses the one that runs. JavaScript reads the first link from the options
   React Native started with, so those options are an object that the scene
   still fills in.

3. **`index.js` is the entry in the background too.** It registers the root
   component, which may never render, and runs the files it imports, where an app
   listens for background work. There is no second entry file.

4. **A module keeps what JavaScript must get** until a listener is there: the
   event is what started JavaScript, so it is older than every listener.

5. **Lists in `Info.plist` add up.** Two modules, or a module and the app, may
   each put values in one list, such as `UIBackgroundModes`. Before, a second
   value for a key was refused. Any other kind of value still is.

## Consequences

- Only an app built with this template can run JavaScript in the background on
  iOS. An app that maintains its native projects by hand copies the change.
- An app that puts heavy work in `index.js` does it at every background start.

## Alternatives

- **Start React Native in `didFinishLaunching` always.** Simpler, but the link
  that opened the app is known only when the scene connects, and
  `Linking.getInitialURL` would return `null`.
- **Start React Native again when a link opens the app.** Tried first: it
  crashed when JavaScript was still starting, and it ends work in progress.
- **A second bundle for background work.** Less code to load, but two entry
  files, two builds, and state that the two do not share.
- **Tasks written in Swift and Kotlin.** An app would write native code for what
  it has in JavaScript.
