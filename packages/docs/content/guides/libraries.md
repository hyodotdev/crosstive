---
title: Use other React Native libraries
description: Install any React Native library beside Crosstive modules, and move the setup its Expo config plugin did into crosstive.json or native/.
---

A Crosstive app takes any library that supports the React Native New
Architecture. Crosstive modules and other libraries are linked the same way,
by React Native autolinking.

## Install one

```bash
npm install react-native-svg
npm run ios
npm run android
```

Running the app again builds the library's native code into it. Crosstive
has nothing to apply for the library: a build reads Crosstive modules,
`crosstive.json`, and `native/`, and React Native links a library's own
native code when the app builds.

## What to use where there is no module

The [Crosstive modules](/modules) reach what the system offers. For the rest,
these libraries support the New Architecture. For buttons, fields, sheets, and
charts there is [`@crosstive/ui`](/ui).

| For                                   | Library                                                                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Animations                            | [`react-native-reanimated`](https://docs.swmansion.com/react-native-reanimated/)                                           |
| Gestures                              | [`react-native-gesture-handler`](https://docs.swmansion.com/react-native-gesture-handler/)                                 |
| Views that move with the keyboard     | [`react-native-keyboard-controller`](https://github.com/kirillzyusko/react-native-keyboard-controller)                     |
| Long lists                            | [`@shopify/flash-list`](https://shopify.github.io/flash-list/)                                                             |
| Pages to swipe between                | [`react-native-pager-view`](https://github.com/callstack/react-native-pager-view)                                          |
| SVG pictures                          | [`react-native-svg`](https://github.com/software-mansion/react-native-svg)                                                 |
| Lottie animations                     | [`lottie-react-native`](https://github.com/lottie-react-native/lottie-react-native)                                        |
| Your own drawing in 2D                | [`@shopify/react-native-skia`](https://shopify.github.io/react-native-skia/)                                               |
| Your own shaders and 3D               | [`react-native-webgpu`](https://github.com/wcandillon/react-native-webgpu)                                                 |
| A view cut out by another one's shape | [`@react-native-masked-view/masked-view`](https://github.com/callstack/masked-view)                                        |
| Purchases through the app stores      | [`crosstive-iap`](/guides/in-app-purchases)                                                                                |
| Errors reported to a service          | [`@sentry/react-native`](https://docs.sentry.io/platforms/react-native/), or your own server with `@crosstive/diagnostics` |

A sheet from the bottom of the screen needs no library: the router
[opens a screen in one](/guides/navigation#open-a-screen-in-a-sheet).

## A library without `Package.swift`

The iOS app builds with SwiftPM, so a library with iOS code must ship a
`Package.swift`. When one does not, React Native's SwiftPM setup stops with an
error that names the library. There are two ways on:

- **Generate the file.** React Native writes one from the library's podspec.
  Keep the result across installs with
  [patch-package](https://github.com/ds300/patch-package).

  ```bash
  npx react-native spm scaffold
  ```

  It cannot write one for a library that mixes Swift with Objective-C or C++,
  such as `react-native-mmkv` and others built on Nitro Modules, and says so.

- **Build the app with CocoaPods.** Set `ios.packageManager` and write `ios/`
  again, which deletes and rewrites it. The app then needs CocoaPods
  installed, and `npm run ios` runs `pod install` when it is needed.

  ```json
  { "name": "MyApp", "ios": { "packageManager": "cocoapods" } }
  ```

  ```bash
  npx crosstive build ios --no-compile --clean --yes
  ```

[SwiftPM or CocoaPods](/cli/build#swiftpm-or-cocoapods) describes the key.

## When the library asks for native setup

A library's instructions may tell you to edit `Info.plist`, the Android
manifest, `AppDelegate`, or a Gradle file. Those files are written by
every build, and an edit there is lost on the next one. Put the setup where
a build reads it:

| The instructions say                                 | Put it in                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| Add a key to `Info.plist`                            | `ios.infoPlist` in `crosstive.json`                           |
| Add a capability or entitlement                      | `ios.entitlements`                                            |
| Add a permission or `<meta-data>` to the manifest    | `android.permissions`, `android.metaData`                     |
| Add anything else to the manifest                    | `native/android/AndroidManifest.xml`                          |
| Add a config file such as `google-services.json`     | `ios.files`, `android.files`                                  |
| Apply a Gradle plugin or add a Maven repository      | `android.gradlePlugins`, `android.mavenRepositories`          |
| Call the SDK in `AppDelegate` or `MainApplication`   | `AppHooks` in `native/ios/` and `native/android/kotlin/`      |
| Set a Podfile option, in an app built with CocoaPods | `ios.useFrameworks`, `ios.staticPods`, `ios.podfileVariables` |

[The `crosstive.json` keys](/cli/build#keys) and
[Add native code and SDKs](/getting-started/native-code) describe each, with
worked recipes for Firebase, Google Mobile Ads, and Hot Updater.

## Libraries made for Expo

[Move an Expo app to Crosstive](/getting-started/from-expo) goes through a whole
app.

- **An Expo config plugin does not run.** Read what the plugin changes, in
  the library's documentation or its `app.plugin.js`, and write the same
  settings once using the table above.
- **A library that imports `expo` or `expo-modules-core` does not work.**
  Crosstive apps do not include Expo's runtime. Use the
  [Crosstive module](/modules) for that feature or a library without the
  dependency.

## Libraries that support only the old architecture

They do not load. Crosstive requires the New Architecture and cannot turn it
off. Most maintained libraries support it; the
[React Native Directory](https://reactnative.directory) shows which.

## Apple TV and the web

A library must support the platform itself. On the web a library needs a
`react-native-web` implementation; on Apple TV, which builds with CocoaPods,
its pod must build for tvOS.
Guard a call the platform lacks with `Platform.OS`.
