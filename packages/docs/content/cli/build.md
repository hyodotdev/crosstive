---
title: crosstive build
description: Build the app for Android, iOS, Apple TV, or the web from crosstive.json and the installed modules.
generated: flags build, config
---

```bash
npx crosstive build android --mode release
npx crosstive build ios --mode Release
npx crosstive build web
```

Builds the app for one platform. Nothing has to be run before it. In a new
app, `npm run web` is `crosstive build web`; to build and start the app on a
simulator or device, use [`run`](/cli/run).

## What it does

1. **Writes the native project.** Reads `crosstive.json`, `native/`, and the
   Crosstive modules among the app's dependencies, and makes the platform's
   directory match: it creates missing files, rewrites changed ones, and
   removes files an earlier build wrote that are no longer needed. A second
   build with the same inputs changes none.
2. **Resolves the native libraries**, on iOS and Apple TV:
   - **SwiftPM, the default on iOS:** runs React Native's SwiftPM setup,
     `react-native spm`. The first run downloads React Native's prebuilt
     frameworks, which takes a few minutes.
   - **CocoaPods:** runs `pod install`, and only when the `Podfile`,
     `package.json`, or a lockfile changed since the last install.
     [`ios.packageManager`](#swiftpm-or-cocoapods) says which one an app
     uses.
3. **Compiles** with the platform's own tool:

   | Platform  | Tool                                                 | Result                                                |
   | --------- | ---------------------------------------------------- | ----------------------------------------------------- |
   | `android` | React Native's `build-android`, which runs Gradle    | With `--mode release`, the App Bundle for Google Play |
   | `ios`     | React Native's `build-ios`, which runs Xcode's build | The app, in the configuration of `--mode Release`     |
   | `tvos`    | `xcodebuild` on the workspace in `tvos/`             | The Apple TV app                                      |
   | `web`     | React Native's `bundle`                              | `web/dist/`, which a web host serves                  |

With `--mode Release`, `ios` builds for a device and signs the app, so set
`ios.teamId` first. `--mode Debug` builds for the simulator.

[What a build does](/getting-started/build) explains what step 1 owns.

## Pass arguments to the tool

An argument or a flag `build` does not have goes to the tool of step 3
unchanged, one that starts with a single dash included:

```bash
npx crosstive build android --mode release
npx crosstive build android --extra-params -PreactNativeArchitectures=arm64-v8a
npx crosstive build tvos -configuration Release -sdk appletvos
```

Put `--` before the arguments when one has the name of a flag `build` has.

With no argument, `tvos` builds for the Apple TV simulator.

## Stop before the compiler

`--no-compile` does steps 1 and 2 and stops. Use it before a build in Xcode
or Android Studio, or before your own `xcodebuild archive` or Gradle task:

```bash
npx crosstive build ios --no-compile
```

You do not have to remember it: the Xcode project and the Gradle project
check themselves before they compile, and a build started outside
`crosstive` stops with `ios/ is out of date` until you run it.

`--check` does none of the steps. It lists what step 1 would change and exits
`1` when the list is not empty, for a CI that keeps `ios/` and `android/` in
Git.

## What the modules add

- **Android:** a `<uses-permission>` for each permission a module requires, and
  each value it needs, such as an SDK's app key, that you set under
  `android.values`. When one is not set, the build fails with
  `ANDROID_VALUE_MISSING` and names it.
- **iOS:** each `Info.plist` key a module requires, with the text you set
  under `ios.infoPlist`. A build never invents that text. When a key has
  none, it fails with `IOS_INFO_PLIST_KEY_MISSING`, names the key and the
  module, and changes nothing.
- **Web:** `web/index.js` loads each installed module before the app runs.

On the web, [`web.output`](/guides/web#choose-what-the-build-writes) also
renders your pages to HTML, as files or on a server.

## Apple TV

When `react-native` in `package.json` is
[react-native-tvos](https://github.com/react-native-tvos/react-native-tvos),
the release that matches React Native's, the app also builds for Apple TV.
`crosstive build tvos` writes `tvos/`, the iOS project built for Apple TV.

```json
{
  "dependencies": { "react-native": "npm:react-native-tvos@0.88.1-0" },
  "overrides": { "react-native": "npm:react-native-tvos@0.88.1-0" }
}
```

Keep `overrides`. A release of react-native-tvos is a prerelease version
such as `0.88.1-0`, which no `react-native` range accepts, so without it npm
refuses the install with `ERESOLVE`. An install that gets past that puts a
second React Native beside react-native-tvos, and the app fails at launch;
[`doctor`](/cli/doctor) reports that as `rn/react-native-duplicated`. Yarn names
the same field `resolutions`.

react-native-tvos builds for iOS and Android too, so one app keeps all four
directories. Without it, `build tvos` fails with `CONFIG_INVALID`.
react-native-tvos publishes no SwiftPM frameworks, so both `ios/` and `tvos/`
of such an app [build with CocoaPods](#swiftpm-or-cocoapods).
A build writes no Apple TV icon or Top Shelf image; add them to `tvos/` and
keep that platform by hand if the store build needs them.

`npm run ios` builds `ios/` only. To run on Apple TV, make `tvos/` current
and open the workspace in Xcode:

```bash
npx crosstive build tvos --no-compile
open tvos/*.xcworkspace
```

A module implemented in Rust has no Intel build for the Apple TV simulator,
so its simulator builds run on Apple silicon Macs only.

## What it does not do

- It does not install or start the app. [`run`](/cli/run) does, for iOS and
  Android.
- It does not sign an iOS archive or upload to a store; see
  [Build for the stores](/getting-started/release).
- It does not run your code. Your Swift and Kotlin in `native/` are compiled
  into the app, not run by the build.
- It does not touch a native directory it did not create. It fails with
  `NATIVE_DIR_NOT_MANAGED`; see
  [Add Crosstive to an app](/getting-started/existing-app).
- It does not keep an edit you made to a file it wrote.
- It does not report an edit to `project.pbxproj` or `PrivacyInfo.xcprivacy`.
  Other tools, such as `pod install`, change both, so a build rewrites them
  only when `crosstive.json`, `native/`, or the template asks for something
  other than what they were made from.

When a build changes `android/`, it also deletes
`android/build/generated/autolinking`. React Native reruns autolinking only
when a lockfile changes, so a new `android.package` would otherwise build
against the old one.

## When a step fails

The command stops at the first step that fails and exits `1`.

- A tool it started failed or could not start: `COMMAND_FAILED`. The tool's
  own output, printed above the error, says why.
- `react-native` is not in `node_modules`: `DEPENDENCIES_NOT_INSTALLED`. Run
  `npm install` first.
- `crosstive.json` or `native/` holds something step 1 refuses:
  `CONFIG_INVALID`, before any file is written.

## Output

With `--json`, the tools' output goes to stderr, and stdout holds one object:
the platform, the installed modules, and the files step 1 changed. `--check`
returns the same list without writing.

```json
{
  "ok": true,
  "data": {
    "platform": "ios",
    "modules": ["@crosstive/device", "@crosstive/kv"],
    "changes": []
  }
}
```

## crosstive.json

```json
{
  "name": "MyApp",
  "displayName": "My App",
  "version": "1.2.0",
  "scheme": ["myapp"],
  "orientation": "portrait",
  "icon": "assets/icon.png",
  "alternateIcons": { "dark": { "icon": "assets/icon-dark.png" } },
  "shareReceiver": { "types": ["image", "link"], "maxFiles": 5 },
  "widgets": [{ "name": "Steps", "title": "Steps", "sizes": ["small"] }],
  "appIntents": [
    {
      "name": "CountSteps",
      "title": "Count my steps",
      "phrases": ["Count my steps with {app}"]
    }
  ],
  "updates": {
    "url": "https://example.com/updates",
    "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEExbgt4Z0KkhgxfAiUjl7lpvubymvEFVQ96DgUsnTyv3zP/Wr/3LeVsnfsRPHpySYNdVIPO6kKPzTRAw8ZPCNNA=="
  },
  "splash": {
    "backgroundColor": "#FFFFFF",
    "image": "assets/splash.png",
    "imageWidth": 160,
    "dark": { "backgroundColor": "#101010" }
  },
  "fonts": ["assets/fonts/Inter-Bold.otf"],
  "locales": { "ko": "assets/locales/ko.json" },
  "ios": {
    "bundleIdentifier": "dev.example.myapp",
    "buildNumber": "7",
    "icon": "assets/app.icon",
    "teamId": "ABCDE12345",
    "infoPlist": {
      "NSFaceIDUsageDescription": "Confirms it is you before showing the key.",
      "UIBackgroundModes": ["fetch"]
    },
    "entitlements": {
      "com.apple.developer.associated-domains": ["applinks:example.com"]
    },
    "files": ["firebase/GoogleService-Info.plist"]
  },
  "android": {
    "package": "dev.example.myapp",
    "versionCode": 7,
    "adaptiveIcon": {
      "foregroundImage": "assets/adaptive-icon.png",
      "backgroundColor": "#1E90FF",
      "monochromeImage": "assets/adaptive-monochrome.png"
    },
    "permissions": ["android.permission.CAMERA"],
    "metaData": { "com.google.android.geo.API_KEY": "your-key" },
    "files": ["firebase/google-services.json"],
    "gradlePlugins": [
      {
        "id": "com.google.gms.google-services",
        "classpath": "com.google.gms:google-services:4.6.0"
      }
    ],
    "values": { "maps_key": "${env.MAPS_KEY}" },
    "minify": true,
    "signing": {
      "storeFile": "UPLOAD_STORE_FILE",
      "storePassword": "UPLOAD_STORE_PASSWORD",
      "keyAlias": "UPLOAD_KEY_ALIAS",
      "keyPassword": "UPLOAD_KEY_PASSWORD"
    }
  }
}
```

Only `name` is required. An unknown key is an error, so a typo is never
silently ignored. `npx crosstive schema config` prints the JSON Schema of the
file.

### Values from the environment

Any text may hold `${env.NAME}`, which becomes the environment variable
`NAME`. A variable that is not set fails with `CONFIG_INVALID` before anything
is written. `doctor` and `--check` need the same variables.

A build does not read `.env` files; load yours first, for example with
`node --env-file=.env node_modules/.bin/crosstive run ios`.

The value ends up in `ios/` or `android/`, and in the app people install. Use
it for keys that differ per environment, not for secrets, and keep the two
directories out of Git when the value should not be there.

### The Android release key

`android.signing` holds the names of four environment variables, never their
values. Gradle reads them when it builds. `storeFile` names the path of the
keystore, absolute or inside the app. While that variable is not set, a release
build is signed with the debug key, which Google Play refuses.

### Icons

`icon` alone is enough: a square PNG of at least 1024 pixels, which a build
resizes for every platform; on the web it is the icon of the browser's tab. The
other settings use what each system can do with an icon of several layers:

```json
{
  "name": "MyApp",
  "icon": "assets/icon.png",
  "ios": { "icon": "assets/app.icon" },
  "android": {
    "adaptiveIcon": {
      "foregroundImage": "assets/icon-foreground.png",
      "backgroundColor": "#1E90FF",
      "monochromeImage": "assets/icon-monochrome.png"
    }
  }
}
```

- **`ios.icon`** is a file saved by Apple's
  [Icon Composer](https://developer.apple.com/icon-composer/). iOS 26 and later
  draw its glass, dark, and tinted looks; Xcode makes a flat icon from it for
  older versions.
- **`android.adaptiveIcon`** is what Android 8 and later cut into the launcher's
  shape. Each image is a square PNG of at least 432 pixels.
  - `foregroundImage` keeps its middle two thirds visible.
  - `backgroundColor`, `backgroundImage`, or both fill the icon behind it. The
    image is drawn on the color.
  - `monochromeImage` is for themed icons, on Android 13 and later. The system
    draws its shape in the user's colors, so its background is transparent.

`alternateIcons` are the icons an app changes to with
[AppIcon](/modules/app-icon).

### SwiftPM or CocoaPods

The iOS app builds with Swift Package Manager. `ios/` links React Native's
SwiftPM packages, and `crosstive` and every module ship a `Package.swift`, so
CocoaPods need not be installed. `ios/Podfile` is still written, as two
comment lines: React Native's CLI finds the iOS project by that file.

`ios.packageManager` chooses what builds the app's native libraries:

```json
{ "name": "MyApp", "ios": { "packageManager": "cocoapods" } }
```

- **Unset** means `swiftpm`, except in an app on
  [react-native-tvos](#apple-tv), which uses `cocoapods`. Setting `swiftpm`
  there fails with `CONFIG_INVALID`.
- **Set `cocoapods`** when an installed library
  [ships no `Package.swift`](/guides/libraries#a-library-without-package-swift).
  The app then needs CocoaPods; `build` and [`run`](/cli/run) run
  `pod install` when it is needed.
- **`ios.useFrameworks`, `ios.staticPods`, and `ios.podfileVariables`** are
  `Podfile` settings. With SwiftPM each fails with `CONFIG_INVALID`: remove
  it, or set `ios.packageManager` to `cocoapods`.

To move an existing app from one to the other, change the key and write
`ios/` again. This deletes `ios/` and rewrites it:

```bash
npx crosstive build ios --no-compile --clean --yes
```

### What each setting changes

| Setting                     | iOS                                                                                            | Android                                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `scheme`                    | `CFBundleURLTypes` in `Info.plist`                                                             | An intent filter on the main activity for each scheme                                                |
| `orientation`               | iPhone orientations in `Info.plist`; iPad keeps all four                                       | `android:screenOrientation` on the main activity                                                     |
| `icon`                      | A 1024-pixel `AppIcon`, drawn on white because the App Store refuses transparency              | `ic_launcher` and a round `ic_launcher_round` at every density                                       |
| `alternateIcons`            | An icon beside `AppIcon` for each name                                                         | `app_icon_<name>`, and an entry for the launcher that the module turns on                            |
| `shareReceiver`             | When the share sheet shows the app; [ShareReceiver](/modules/share-receiver)                   | An intent filter on the main activity for what the app takes                                         |
| `widgets`                   | An entry of the app extension that draws them; [Widgets](/modules/widgets)                     | A receiver, and its texts and sizes                                                                  |
| `appIntents`                | A Swift file with what Siri and Shortcuts can ask for; [AppIntents](/modules/app-intents)      | -                                                                                                    |
| `updates`                   | The host, the key, and the ID of the native code, in `Info.plist`; [Updates](/modules/updates) | The same, in a `<meta-data>` of the manifest                                                         |
| `splash`                    | `LaunchScreen.storyboard`: the color, and the image centered at `imageWidth` points            | A start theme: the color and image before Android 12, the system splash screen from Android 12 on    |
| `ios.infoPlist`             | Entries of `Info.plist`: text, numbers, booleans, arrays, and dictionaries                     | -                                                                                                    |
| `ios.entitlements`          | `<name>.entitlements`, and the target's Code Signing Entitlements build setting points at it   | -                                                                                                    |
| `ios.files`                 | Each file copied into the app folder and added to the bundle's resources                       | -                                                                                                    |
| `ios.icon`                  | An Icon Composer file, drawn instead of `icon`; see [icons](#icons)                            | -                                                                                                    |
| `android.adaptiveIcon`      | -                                                                                              | The adaptive launcher icon of Android 8 and later                                                    |
| `android.permissions`       | -                                                                                              | A `<uses-permission>` for each, beside the ones modules require                                      |
| `android.metaData`          | -                                                                                              | A `<meta-data>` in `<application>` for each entry                                                    |
| `android.files`             | -                                                                                              | Each file copied into `android/app/`                                                                 |
| `android.gradlePlugins`     | -                                                                                              | The plugin's `classpath` in `android/build.gradle`, and `apply plugin` in `android/app/build.gradle` |
| `splash.dark`               | The color of the launch screen in dark mode                                                    | The color of the splash screen in dark mode                                                          |
| `fonts`                     | Each file in the bundle, and `UIAppFonts` in `Info.plist`                                      | Each file in `assets/fonts/`                                                                         |
| `locales`                   | `InfoPlist.strings` of each language                                                           | The app name of each language                                                                        |
| `ios.teamId`                | The development team that signs the app                                                        | -                                                                                                    |
| `ios.scheme`                | URL schemes added to `scheme`                                                                  | -                                                                                                    |
| `ios.packageManager`        | The project file and `Podfile` of [SwiftPM or CocoaPods](#swiftpm-or-cocoapods)                | -                                                                                                    |
| `ios.useFrameworks`         | CocoaPods only: `use_frameworks!` in the `Podfile`, `static` or `dynamic`                      | -                                                                                                    |
| `ios.staticPods`            | CocoaPods only: pods that stay static libraries under `ios.useFrameworks`                      | -                                                                                                    |
| `ios.podfileVariables`      | CocoaPods only: a Ruby global in the `Podfile` for each, which podspecs read                   | -                                                                                                    |
| `android.minify`            | -                                                                                              | R8 for release builds                                                                                |
| `android.mavenRepositories` | -                                                                                              | A repository for each, as a URL or a path inside the app                                             |
| `android.gradleProperties`  | -                                                                                              | Lines of `gradle.properties`, added to or replacing the template's                                   |
| `android.values`            | -                                                                                              | A string resource for each, also usable as `${name}` in `native/android/AndroidManifest.xml`         |
| `android.signing`           | -                                                                                              | The key of a release build; see [above](#the-android-release-key)                                    |

Paths are relative to the app. A missing file fails with `CONFIG_INVALID`
before anything is written, and so does an icon that breaks a rule
[below](#icons).

A value in `android.values` may be empty text. The app then builds without
the key, and a module that reads it reports that the key is not set.

On the web, `displayName` becomes the page title, `icon` the picture in the tab,
and `fonts` are loaded; besides `web`, the other settings do not apply.

Name a font file after the font's PostScript name, the name Font Book shows
for it. iOS finds a font by that name and Android by its file name, so
`fontFamily` is then the same on every platform.

A package can bring fonts, as [`@crosstive/ui`](/ui) does with its icons. The build
adds them by itself, and a font of the app with the same file name stands in for
the package's.

A `locales` file is a JSON object of `Info.plist` texts, such as
`{ "NSCameraUsageDescription": "..." }`. A key that `Info.plist` does not have
is an error. `CFBundleDisplayName` translates the name under the icon on both
platforms.

Some `Info.plist` keys hold the value of another setting, such as
`CFBundleDisplayName`, or are needed to start the app, such as
`UILaunchStoryboardName`; setting one in `ios.infoPlist` is an error. Set URL
types with `scheme` and `ios.scheme`, not `ios.infoPlist.CFBundleURLTypes`.

A list, such as `UIBackgroundModes`, also gets what the installed modules put in
it; keep only the app's own values there.

`ios.infoPlist` can also replace a default of the template, such as
`UIViewControllerBasedStatusBarAppearance`.

A native change these settings cannot express goes in
[`native/`](/getting-started/native-code).
