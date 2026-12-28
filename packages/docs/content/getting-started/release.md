---
title: Build for the stores
description: Set the version and signing in crosstive.json, then build the Android App Bundle with crosstive build and the iOS archive with Xcode.
---

Crosstive has no build service. You build the store files on your own Mac or
in your own CI, where `crosstive build` runs Gradle and Xcode, and upload
them with the stores' tools.

## Set the version

```json
{
  "name": "MyApp",
  "version": "1.2.0",
  "ios": { "bundleIdentifier": "dev.example.myapp", "buildNumber": "7" },
  "android": { "package": "dev.example.myapp", "versionCode": 7 }
}
```

`version` is what people see in the store. `ios.buildNumber` and
`android.versionCode` tell two uploads of one version apart, and each store
refuses a number it has already seen: raise them for every upload. The next
build writes them into the native projects.

## Android

1. Create an upload key once, and keep it and its passwords out of Git:

   ```bash
   keytool -genkeypair -v -storetype PKCS12 -keystore upload.keystore \
     -alias upload -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Name four environment variables in `crosstive.json`. The file holds their
   names, never the values:

   ```json
   {
     "android": {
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

3. Set the variables and build:

   ```bash
   export UPLOAD_STORE_FILE=/path/to/upload.keystore
   export UPLOAD_STORE_PASSWORD=...
   export UPLOAD_KEY_ALIAS=upload
   export UPLOAD_KEY_PASSWORD=...
   npx crosstive build android --mode release
   ```

The bundle is `android/app/build/outputs/bundle/release/app-release.aab`.
Upload it in the Play Console. While the variable that names the keystore is
not set, the build is signed with the debug key and Google Play refuses it.

`android.minify` turns on R8, which shrinks the app. A library that R8 breaks
needs keep rules in
[`native/android/proguard-rules.pro`](/getting-started/native-code).

## iOS

1. Set your team, and make `ios/` ready for Xcode:

   ```json
   { "ios": { "teamId": "ABCDE12345" } }
   ```

   ```bash
   npx crosstive build ios --no-compile
   ```

2. Open `ios/MyApp.xcodeproj` in Xcode, choose **Any iOS Device**, and run
   **Product > Archive**. Xcode signs the archive with your team's
   certificates, and **Distribute App** uploads it to App Store Connect.

From a script, `xcodebuild archive` and `xcodebuild -exportArchive` do the
same; both are Apple's tools and take the project and the scheme named after
your app.

In an app that [builds with CocoaPods](/cli/build#swiftpm-or-cocoapods), open
or name `ios/MyApp.xcworkspace`, not the project.

Capabilities such as push messages or associated domains go under
`ios.entitlements`. A capability the provisioning profile lacks fails the
archive, so turn it on for the App ID in the Apple Developer portal first.

## Before you upload

- Test the release build on a real phone:
  `npm run ios -- --mode Release` and
  `npm run android -- --mode release`.
- A value written with `${env.NAME}` is read when the native project is
  written. Set the production values in the shell that runs
  `crosstive build`.

## After the release

New JavaScript can reach installed apps without a store release; new native
code cannot.
[`Updates`](/modules/updates) does it, from files on your own host. An update runs only on
the native code it was made for, so note the ID of each release:

```bash
npx crosstive updates runtime ios
```

[Codemagic](/guides/codemagic) can make and upload each update for you.
