# 0025: A member the platform lacks does not throw

## Status

Accepted. Approved by Hyo on 2026-12-20, who asked that every module work on as
many platforms as it can and that `unavailable` never crash an app.

## Context

A call to a member the platform lacks threw `unavailable`. In a render or an
event handler nothing catches it, and in a release build React Native then
closes the app. The types did not mention it, so the first sign was a crash on
the platform the developer had not tried.

Ten modules stopped at iOS and Android although a browser or an Apple TV has
what they need. And on the web a second tab of an app stayed blank, because the
first one held the app's files.

## Decision

1. **A synchronous member returns `null`** where the platform lacks it, and its
   TypeScript type says so: `sdkIntAndroid(): number | null`. One that returns
   nothing does nothing.
2. **An event stays silent.** Subscribing works, and the listener never runs.
3. **An async member still rejects** with `unavailable`. The caller of a Promise
   handles errors already, and "there is no sign-in here" differs from "the
   user cancelled", which is `null`.
4. **While a server renders, every call still fails**, as
   [0024](0024-typed-routes-and-rendered-pages.md) decided.
5. **A spec names the platforms where a call has an effect.** The tables in the
   docs come from it, so a member that could only do nothing or fail there is
   left out, as Haptics is on Apple TV. A value that is true there stays: an Apple
   TV's battery has no level and is connected to power.
6. **The newest tab of a web app has its files.** The earlier tab stores what it
   holds, hands them over, and loads again when the user returns to it.

## Where modules work now

- **The web** gains Haptics, Location, ImagePicker, ImageManipulator, SystemUi,
  Application, and SecureStore. It lacks MediaLibrary, AppleAuthentication,
  TrackingTransparency, InAppUpdates, `Location.address`, and biometrics.
- **Apple TV** gains Location, ImageManipulator, SystemUi, SecureStore,
  MediaLibrary, AppleAuthentication, and TrackingTransparency. It lacks Haptics,
  ImagePicker, InAppUpdates, recording, and biometrics.

SecureStore on the web encrypts with a key that no script can read. A script
running on the page can still ask for the values, so it protects less than the
Keychain, and the module's page says so.

## Consequences

- Code that reads `Device.sdkIntAndroid()`, `Device.idfvIOS()`, or
  `TrackingTransparency.status()` has to handle `null`. A `Platform.OS` check
  does not narrow the type; `?? 0` or a `null` check does.
- Code that caught `unavailable` from a synchronous member gets `null` instead.
- An app that waits for an event which never comes there waits forever, so a
  module's page names the events a platform lacks.

## Alternatives

- **Keep throwing, and document the guards.** The crash appears only on the
  platform nobody tried.
- **Resolve async members with `null` too.** `signIn` returns `null` when the
  user closes the sheet, so the app could not tell the two apart.
- **Return `null` without changing the types.** The code compiles and then
  fails further on.
- **A `supports()` function per module.** One more call to remember, with the
  same crash when it is forgotten.
