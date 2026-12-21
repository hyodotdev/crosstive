---
title: Official modules
description: The modules maintained in the Crosstive repository, released together at one version, where each works, and how to install one.
generated: platforms
---

| Module                                                 | Package                            | Kind                                 | What it does                                                      |
| ------------------------------------------------------ | ---------------------------------- | ------------------------------------ | ----------------------------------------------------------------- |
| [Kv](/modules/kv)                                      | `@crosstive/kv`                    | Thick (Rust)                         | Persistent key-value storage with synchronous reads               |
| [FileSystem](/modules/file-system)                     | `@crosstive/file-system`           | Thick (Rust)                         | Reading and writing the app's files                               |
| [SecureStore](/modules/secure-store)                   | `@crosstive/secure-store`          | Thin (Swift, Kotlin, and TypeScript) | Small secrets, encrypted by the system or the browser             |
| [Crypto](/modules/crypto)                              | `@crosstive/crypto`                | Thick (Rust)                         | SHA-2 digests and secure random bytes                             |
| [Device](/modules/device)                              | `@crosstive/device`                | Thin (Swift, Kotlin, and TypeScript) | Device model, system version, battery, biometric confirmation     |
| [Application](/modules/application)                    | `@crosstive/application`           | Thin (Swift, Kotlin, and TypeScript) | Identifier, version, and build of the installed app               |
| [Localization](/modules/localization)                  | `@crosstive/localization`          | Thin (Swift, Kotlin, and TypeScript) | The user's preferred languages                                    |
| [SystemUi](/modules/system-ui)                         | `@crosstive/system-ui`             | Thin (Swift, Kotlin, and TypeScript) | The color the system draws behind the app                         |
| [Haptics](/modules/haptics)                            | `@crosstive/haptics`               | Thin (Swift, Kotlin, and TypeScript) | Short taps and vibration patterns                                 |
| [Audio](/modules/audio)                                | `@crosstive/audio`                 | Thin (Swift, Kotlin, and TypeScript) | Microphone recording and sound playback                           |
| [ImagePicker](/modules/image-picker)                   | `@crosstive/image-picker`          | Thin (Swift, Kotlin, and TypeScript) | The system's photo and video picker                               |
| [ImageManipulator](/modules/image-manipulator)         | `@crosstive/image-manipulator`     | Thin (Swift, Kotlin, and TypeScript) | Smaller JPEG copies of pictures                                   |
| [MediaLibrary](/modules/media-library)                 | `@crosstive/media-library`         | Thin (Swift and Kotlin)              | Photo library access and thumbnails on iOS, Apple TV, and Android |
| [VideoThumbnails](/modules/video-thumbnails)           | `@crosstive/video-thumbnails`      | Thin (Swift, Kotlin, and TypeScript) | A picture from one frame of a video                               |
| [VideoCompressor](/modules/video-compressor)           | `@crosstive/video-compressor`      | Thin (Swift and Kotlin)              | Smaller video files before an upload on iOS and Android           |
| [Location](/modules/location)                          | `@crosstive/location`              | Thin (Swift, Kotlin, and TypeScript) | The device's position and its address                             |
| [AppleAuthentication](/modules/apple-authentication)   | `@crosstive/apple-authentication`  | Thin (Swift)                         | Sign in with Apple on iOS and Apple TV                            |
| [GoogleSignIn](/modules/google-sign-in)                | `@crosstive/google-sign-in`        | Thin (Swift and Kotlin)              | Sign in with Google on iOS and Android                            |
| [KakaoLogin](/modules/kakao-login)                     | `@crosstive/kakao-login`           | Thin (Swift and Kotlin)              | Sign in with Kakao on iOS and Android                             |
| [NaverLogin](/modules/naver-login)                     | `@crosstive/naver-login`           | Thin (Swift and Kotlin)              | Sign in with Naver on iOS and Android                             |
| [TrackingTransparency](/modules/tracking-transparency) | `@crosstive/tracking-transparency` | Thin (Swift)                         | Apple's tracking permission on iOS and Apple TV                   |
| [InAppUpdates](/modules/in-app-updates)                | `@crosstive/in-app-updates`        | Thin (Kotlin)                        | Updates from Google Play on Android                               |
| [Clipboard](/modules/clipboard)                        | `@crosstive/clipboard`             | Thin (Swift, Kotlin, and TypeScript) | Text, HTML, and pictures on the clipboard                         |
| [KeepAwake](/modules/keep-awake)                       | `@crosstive/keep-awake`            | Thin (Swift, Kotlin, and TypeScript) | Keeping the screen on                                             |
| [Network](/modules/network)                            | `@crosstive/network`               | Thin (Swift, Kotlin, and TypeScript) | Whether the device is online, and how                             |
| [Brightness](/modules/brightness)                      | `@crosstive/brightness`            | Thin (Swift and Kotlin)              | The screen's brightness on iOS and Android                        |
| [ScreenOrientation](/modules/screen-orientation)       | `@crosstive/screen-orientation`    | Thin (Swift, Kotlin, and TypeScript) | Which way the screen is turned, and locking it                    |
| [ScreenCapture](/modules/screen-capture)               | `@crosstive/screen-capture`        | Thin (Swift and Kotlin)              | Hiding the screen from captures, and hearing of screenshots       |
| [Images](/modules/image)                               | `@crosstive/image`                 | Thin (Swift, Kotlin, and TypeScript) | A cached picture view with placeholders and animated formats      |
| [VideoPlayer](/modules/video)                          | `@crosstive/video`                 | Thin (Swift, Kotlin, and TypeScript) | A video player view for files and streams                         |
| [DatePicker](/modules/date-picker)                     | `@crosstive/date-picker`           | Thin (Swift, Kotlin, and TypeScript) | The system's date and time pickers                                |
| [Speech](/modules/speech)                              | `@crosstive/speech`                | Thin (Swift, Kotlin, and TypeScript) | Reading text aloud with the system's voices                       |
| [DocumentPicker](/modules/document-picker)             | `@crosstive/document-picker`       | Thin (Swift, Kotlin, and TypeScript) | Choosing files from the device and its cloud drives               |
| [Sharing](/modules/sharing)                            | `@crosstive/sharing`               | Thin (Swift, Kotlin, and TypeScript) | The system's share sheet for text, links, and files               |
| [WebBrowser](/modules/web-browser)                     | `@crosstive/web-browser`           | Thin (Swift, Kotlin, and TypeScript) | An in-app browser, and sign-in that returns to the app            |
| [StoreReview](/modules/store-review)                   | `@crosstive/store-review`          | Thin (Swift and Kotlin)              | The store's review prompt and the app's store page                |
| [Notifications](/modules/notifications)                | `@crosstive/notifications`         | Thin (Swift and Kotlin)              | Local notifications, permission, and push tokens                  |
| [FirebaseMessaging](/modules/firebase-messaging)       | `@crosstive/firebase-messaging`    | Thin (Swift and Kotlin)              | Push messages from Firebase Cloud Messaging                       |
| [FirebaseCrashlytics](/modules/firebase-crashlytics)   | `@crosstive/firebase-crashlytics`  | Thin (Swift and Kotlin)              | Crash and error reports in Firebase Crashlytics                   |
| [GoogleMobileAds](/modules/google-mobile-ads)          | `@crosstive/google-mobile-ads`     | Thin (Swift and Kotlin)              | Ads from Google AdMob, with the consent they need                 |
| [FirebaseAnalytics](/modules/firebase-analytics)       | `@crosstive/firebase-analytics`    | Thin (Swift and Kotlin)              | Events and user properties in Google Analytics for Firebase       |

[Where each one works](#platforms) is the last table on this page.

## Install one

```bash
npx crosstive add kv
npm install
```

Then build the app again with `npm run ios`, `npm run android`, or
`npm run web`; each first applies what the module declares to the native
project. Every module is
released with `crosstive` at one version, and `add` pins the module to the
version of yours, as the .NET MAUI or Expo SDK version does: pick the modules,
not their versions. In an app whose native projects you maintain by hand,
run `pod install` and `npx crosstive doctor` instead; see
[Add Crosstive to an app](/getting-started/existing-app).

## Missing a module

Every module is maintained here, in one repository, so they share one API
style and one release. When an app needs an API no module has, open an
[issue](https://github.com/hyodotdev/crosstive/issues) or a pull request
rather than writing a module of your own; the planned list is in
[`modules/README.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/README.md).

## Reading a module page

Each page starts with usage and behavior notes written by hand. The
**API reference** below them is generated from the module's Rust spec, so its
signatures, fields, and error codes are the ones the installed package has.
The same reference ships inside each package as `generated/reference.md`.

To see what the modules in your project require:

```bash
npx crosstive modules list
```

## More platforms

A module written in Rust, such as Kv, runs on a new platform without new code.
A module that wraps a system API needs an implementation there, and until it
has one the app still builds and
[its calls do not crash](/concepts/js-boundary-and-threads#platform-only-members). Windows
and macOS come next, once their React Native reaches the version Crosstive
uses; Linux is not scheduled.
[ADR 0017](https://github.com/hyodotdev/crosstive/blob/main/knowledge/decisions/0017-platforms-beyond-mobile-and-web.md)
has the reasons.
