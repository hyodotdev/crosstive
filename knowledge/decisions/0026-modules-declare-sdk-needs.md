# 0026: A module declares what its SDK needs from the app

## Status

Accepted. Approved by Hyo on 2026-12-21. Hyo planned the next modules on
2026-12-20: the rest of the feature
set an app expects, and sign-in with Google, Kakao, and Naver.

## Context

A module's spec already says which permissions a member needs
([0012](0012-prebuild-owns-native-directories.md)), and every build adds them.
That covers a camera or a location, not a third-party SDK. Signing in with
Kakao or Naver needs more from the app:

- **A Swift package.** CocoaPods trunk has been read-only since 2026-12-02, so
  new versions of these SDKs ship only through Swift Package Manager.
- **A URL scheme** that brings the user back from the SDK's app, built from
  the app's own key: Kakao returns to `kakao<app key>://`.
- **The schemes of other apps** the SDK opens, which iOS answers only when
  `LSApplicationQueriesSchemes` lists them.
- **An app key in the Android manifest**, which the SDK reads from a
  `<meta-data>` entry.

Without a declaration, each app adds these by hand in `native/`, and a
missing one shows up when a user taps "Sign in".

A sign-in call also takes options: scopes, a nonce, a prompt. Today a record
field that is `Option<T>` in Rust is `field: T | null` in TypeScript, so every
caller writes `null` for each option it does not use.

## Decision

1. **`crosstive-module.json` gains six fields**, next to `status`:

   ```json
   {
     "status": "implemented",
     "ios": {
       "packages": [
         {
           "url": "https://github.com/kakao/kakao-ios-sdk",
           "version": "2.30.0",
           "products": ["KakaoSDKUser"]
         }
       ],
       "urlSchemes": ["kakao${KakaoAppKey}"],
       "queriedSchemes": ["kakaokompassauth", "kakaolink"]
     },
     "android": {
       "values": ["kakao_app_key"],
       "mavenRepositories": [
         "https://devrepo.kakao.com/nexus/content/groups/public/"
       ]
     }
   }
   ```

   - `ios.packages`: Swift packages the implementation imports. The generator
     adds them to the module's `Package.swift` and, for an app on CocoaPods,
     to its podspec. Any later version of the same major version fits.
   - `ios.urlSchemes`: schemes a build adds to the app's `Info.plist`.
     `${Key}` is the text of that key in `ios.infoPlist`, which the module
     requires, so the app writes its key once.
   - `ios.queriedSchemes`: added to `LSApplicationQueriesSchemes`, beside the
     app's own.
   - `ios.infoPlist`: fixed `Info.plist` entries the implementation relies
     on, such as `"FirebaseAppDelegateProxyEnabled": false`. A build adds
     them, and stops with `CONFIG_INVALID` when the app sets another value.
     Added on 2026-12-22 with Hyo's approval.
   - `android.values`: names the app sets in `android.values` in
     `crosstive.json`. The module's manifest reads each as `${name}`.
   - `android.mavenRepositories`: `https://` repositories that hold the
     module's dependencies. A build adds them after the app's own.

   - `android.buildIds`: names of string resources. Every Android build
     writes a new ID, 32 lowercase hexadecimal digits, into each, as
     Crashlytics needs for `com.google.firebase.crashlytics.mapping_file_id`.
     Added on 2026-12-22 with Hyo's approval.
   - `startsAtLaunch`, next to `status`: the app creates the module when it
     starts instead of at its first call from JavaScript, for a module that
     must run before JavaScript does, such as a crash reporter. Only a module
     implemented in Swift and Kotlin can set it. Added on 2026-12-22 with
     Hyo's approval.

   A module also ships resources in `android/res/`, which its generated
   Gradle file adds to the library (added on 2026-12-22), and the rules a
   shrunk release build needs as `android/consumer-rules.pro`, which the same
   file applies.

2. **A build refuses to run without a value a module reads**, with the new
   error code `ANDROID_VALUE_MISSING`, as it does for a missing `Info.plist`
   text. Gradle would otherwise stop later without saying where the value
   goes. `crosstive doctor` reports it as `modules/android-value-missing`.

3. **An optional field of a record that is only passed in may be left out.**
   When JavaScript passes a record to a module and no member returns it, its
   `Option<T>` fields become `field?: T | null`. A record that a member
   returns keeps `field: T | null`, so code that reads it always finds the
   field. The C++ and web glue already read `undefined` as no value.

4. **A CLI that does not know a field refuses the module**, with
   `MODULE_INVALID`, instead of building without what the module needs.

## Evidence

- All 18 modules and fixtures generate the same files with the change; no
  published module uses the new fields yet.
- `build_adds_what_a_module_sdk_needs` in `crates/crosstive-cli/tests/cli.rs`
  builds an app with a module that declares them, checks the error and the
  doctor finding without the value, and the `Info.plist` with it.
- Kakao's iOS SDK 2.30.0 and Naver's 6.0.0 are published as Swift packages;
  React Native 0.88's `spm_dependency` adds a Swift package to a pod.

## Consequences

- The first modules that use the fields are the sign-in modules; their specs
  are reviewed separately.
- `crosstive-module.json` becomes a public contract for module authors: the
  fields are documented in
  [`04-modules.md`](../internal/04-modules.md#what-an-sdk-needs-from-the-app).
- An app on Apple TV builds a module with packages without its
  implementation, as it builds any module that does not target tvOS.

## Alternatives

- **Declaring the SDK needs in the Rust spec**, like permissions. Rejected:
  they belong to the implementation, not to the API. A Swift package is not
  part of the contract JavaScript sees.
- **Leaving them to each app's `native/` folder.** Rejected: every app would
  repeat the same steps, and a missing one fails only when a user signs in.
- **Making every optional field optional in TypeScript.** Rejected: code that
  reads a returned record would have to tell `undefined` from `null`.
