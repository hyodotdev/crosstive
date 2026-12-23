---
title: Add native code and SDKs
description: Keep an SDK's setup code, manifest entries, and resources in native/, so ios/ and android/ stay generated.
---

Some libraries need more than a setting: code that runs when the app starts,
an activity in the Android manifest, a ProGuard rule. Put it in a folder named
`native/` beside `crosstive.json`. The app owns this folder. A build puts
it into `ios/` and `android/` and never writes to it.

Look for a [setting](/cli/build#keys) first. Permissions, fonts,
Gradle plugins, Maven repositories, and CocoaPods options have one.

## What goes where

| Path                                 | What happens to it                                                      |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `native/ios/*.swift`                 | Compiled into the iOS and Apple TV apps                                 |
| `native/android/kotlin/`             | Compiled into the Android app                                           |
| `native/android/AndroidManifest.xml` | Merged over the generated manifest                                      |
| `native/android/res/`                | Merged over the generated resources; one with the same name replaces it |
| `native/android/proguard-rules.pro`  | Added to the rules of a release build with `android.minify`             |

Anything else in `native/ios/` or `native/android/` is an error, so a misplaced
file is never silently ignored. After you add or remove a file, run
`npm run ios` or `npm run android` again. An edit to a file that is already
there needs the same.

## Run code at startup

Write a class named `AppHooks` that extends `CrosstiveAppHooks`, and override
the points you need. The file names are fixed.

```swift
// native/ios/AppHooks.swift
import FirebaseCore
import UIKit

class AppHooks: CrosstiveAppHooks {
  override func didFinishLaunching(
    _ application: UIApplication,
    options: [UIApplication.LaunchOptionsKey: Any]?
  ) {
    FirebaseApp.configure()
  }
}
```

```kotlin
// native/android/kotlin/AppHooks.kt
package dev.example.myapp

import android.app.Application

class AppHooks : CrosstiveAppHooks() {
  override fun onApplicationCreate(application: Application) {
    // Start an SDK here.
  }
}
```

In Kotlin the package is your `android.package`.

| Point                                | Swift                            | Kotlin                             |
| ------------------------------------ | -------------------------------- | ---------------------------------- |
| The app starts, before React Native  | `didFinishLaunching(_:options:)` | `onApplicationCreate(application)` |
| A URL opens the app                  | `open(_:)`                       | -                                  |
| A release build loads its JavaScript | `bundleURL()`                    | `jsBundleFile(application)`        |

Return `true` from `open(_:)` when the URL was yours, such as the answer of a
sign-in SDK, and `Linking` does not receive it. The URL that started the app
also reaches `Linking.getInitialURL()`. On Android an SDK receives its URL in
its own activity; add it to the manifest.

## Change the Android manifest

`native/android/AndroidManifest.xml` is an ordinary manifest that Gradle merges
over the generated one. Use a `tools:` marker to replace or remove a value:

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <uses-permission
        android:name="android.permission.ACCESS_FINE_LOCATION"
        tools:node="remove" />

    <application>
      <activity
        android:name=".MainActivity"
        android:windowSoftInputMode="adjustPan"
        tools:replace="android:windowSoftInputMode" />

      <activity
        android:name="com.kakao.sdk.auth.AuthCodeHandlerActivity"
        android:exported="true">
        <intent-filter>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.DEFAULT" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data android:host="oauth" android:scheme="kakao${kakao_app_key}" />
        </intent-filter>
      </activity>
    </application>
</manifest>
```

`${kakao_app_key}` comes from `android.values` in `crosstive.json`. The
generated names you can rely on are the activity `.MainActivity`, the
application `.MainApplication`, and the theme `AppTheme`.

## Recipes

An Expo config plugin does not run here. Write what it would have set once.
These were worked out on a full app.

The first two set `Podfile` options, which exist only in an app that
[builds with CocoaPods](/cli/build#swiftpm-or-cocoapods), so they set
`ios.packageManager` too.

**Firebase.** React Native Firebase 27 installs Firebase through Swift Package
Manager, which needs dynamic frameworks. Pods whose C++ headers do not resolve
from one stay static. Start Firebase in `didFinishLaunching`, as above.

```json
{
  "ios": {
    "files": ["GoogleService-Info.plist"],
    "packageManager": "cocoapods",
    "useFrameworks": "dynamic",
    "staticPods": ["NitroModules"]
  },
  "android": {
    "files": ["google-services.json"],
    "gradlePlugins": [
      {
        "id": "com.google.gms.google-services",
        "classpath": "com.google.gms:google-services:4.6.0"
      }
    ]
  }
}
```

**Google Mobile Ads with dynamic frameworks.** Its SDK is a static binary, and
the library reads a Podfile global for that:

```json
{
  "ios": {
    "packageManager": "cocoapods",
    "podfileVariables": { "RNGoogleMobileAdsAsStaticFramework": true }
  }
}
```

**Another update tool than [`Updates`](/modules/updates), such as Hot Updater.** Give a
release build the bundle it downloaded:

```swift
override func bundleURL() -> URL? { HotUpdater.bundleURL() }
```

```kotlin
override fun jsBundleFile(application: Application): String? =
    HotUpdater.getJSBundleFile(application)
```
