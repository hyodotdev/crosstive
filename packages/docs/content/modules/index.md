---
title: Official modules
description: The modules maintained in the Crosstive repository, released together at one version, where each works, and how to install one.
generated: platforms
---

| Module                                                  | Package                             | Written in                    | What it does                                                                |
| ------------------------------------------------------- | ----------------------------------- | ----------------------------- | --------------------------------------------------------------------------- |
| [Kv](/modules/kv)                                       | `@crosstive/kv`                     | Rust                          | Persistent key-value storage with synchronous reads                         |
| [FileSystem](/modules/file-system)                      | `@crosstive/file-system`            | Rust                          | Reading and writing the app's files                                         |
| [SecureStore](/modules/secure-store)                    | `@crosstive/secure-store`           | Swift, Kotlin, and TypeScript | Small secrets, encrypted by the system or the browser                       |
| [Crypto](/modules/crypto)                               | `@crosstive/crypto`                 | Rust                          | Digests, encryption, UUIDs, and secure random bytes                         |
| [Device](/modules/device)                               | `@crosstive/device`                 | Swift, Kotlin, and TypeScript | Device model, system version, battery, biometric confirmation               |
| [Application](/modules/application)                     | `@crosstive/application`            | Swift, Kotlin, and TypeScript | Identifier, version, and build of the installed app                         |
| [Localization](/modules/localization)                   | `@crosstive/localization`           | Swift, Kotlin, and TypeScript | The user's preferred languages                                              |
| [SystemUi](/modules/system-ui)                          | `@crosstive/system-ui`              | Swift, Kotlin, and TypeScript | The launch screen, the color behind the app, Android's navigation bar       |
| [Haptics](/modules/haptics)                             | `@crosstive/haptics`                | Swift, Kotlin, and TypeScript | Short taps and vibration patterns                                           |
| [Audio](/modules/audio)                                 | `@crosstive/audio`                  | Swift, Kotlin, and TypeScript | Recording, live microphone sound, and playback with lock-screen controls    |
| [ImagePicker](/modules/image-picker)                    | `@crosstive/image-picker`           | Swift, Kotlin, and TypeScript | The system's photo and video picker                                         |
| [ImageManipulator](/modules/image-manipulator)          | `@crosstive/image-manipulator`      | Swift, Kotlin, and TypeScript | Smaller, cropped, turned, or mirrored copies of pictures                    |
| [MediaLibrary](/modules/media-library)                  | `@crosstive/media-library`          | Swift and Kotlin              | Photo library access and thumbnails on iOS, Apple TV, and Android           |
| [VideoThumbnails](/modules/video-thumbnails)            | `@crosstive/video-thumbnails`       | Swift, Kotlin, and TypeScript | A picture from one frame of a video                                         |
| [VideoCompressor](/modules/video-compressor)            | `@crosstive/video-compressor`       | Swift and Kotlin              | Smaller video files before an upload on iOS and Android                     |
| [Location](/modules/location)                           | `@crosstive/location`               | Swift, Kotlin, and TypeScript | The device's position and its address                                       |
| [AppleAuthentication](/modules/apple-authentication)    | `@crosstive/apple-authentication`   | Swift                         | Sign in with Apple, with Apple's own button                                 |
| [GoogleSignIn](/modules/google-sign-in)                 | `@crosstive/google-sign-in`         | Swift and Kotlin              | Sign in with Google on iOS and Android                                      |
| [KakaoLogin](/modules/kakao-login)                      | `@crosstive/kakao-login`            | Swift and Kotlin              | Sign in with Kakao on iOS and Android                                       |
| [NaverLogin](/modules/naver-login)                      | `@crosstive/naver-login`            | Swift and Kotlin              | Sign in with Naver on iOS and Android                                       |
| [TrackingTransparency](/modules/tracking-transparency)  | `@crosstive/tracking-transparency`  | Swift                         | Apple's tracking permission on iOS and Apple TV                             |
| [InAppUpdates](/modules/in-app-updates)                 | `@crosstive/in-app-updates`         | Kotlin                        | Updates from Google Play on Android                                         |
| [Clipboard](/modules/clipboard)                         | `@crosstive/clipboard`              | Swift, Kotlin, and TypeScript | Text, HTML, and pictures on the clipboard                                   |
| [KeepAwake](/modules/keep-awake)                        | `@crosstive/keep-awake`             | Swift, Kotlin, and TypeScript | Keeping the screen on                                                       |
| [Network](/modules/network)                             | `@crosstive/network`                | Swift, Kotlin, and TypeScript | Whether the device is online, and how                                       |
| [Brightness](/modules/brightness)                       | `@crosstive/brightness`             | Swift and Kotlin              | The screen's brightness on iOS and Android                                  |
| [ScreenOrientation](/modules/screen-orientation)        | `@crosstive/screen-orientation`     | Swift, Kotlin, and TypeScript | Which way the screen is turned, and locking it                              |
| [ScreenCapture](/modules/screen-capture)                | `@crosstive/screen-capture`         | Swift and Kotlin              | Hiding the screen from captures, and turning a view into a picture          |
| [Images](/modules/image)                                | `@crosstive/image`                  | Swift, Kotlin, and TypeScript | A cached picture view with placeholders and animated formats                |
| [VideoPlayer](/modules/video)                           | `@crosstive/video`                  | Swift, Kotlin, and TypeScript | A video player view for files and streams                                   |
| [DatePicker](/modules/date-picker)                      | `@crosstive/date-picker`            | Swift, Kotlin, and TypeScript | The system's date and time pickers                                          |
| [Speech](/modules/speech)                               | `@crosstive/speech`                 | Swift, Kotlin, and TypeScript | Reading text aloud with the system's voices                                 |
| [DocumentPicker](/modules/document-picker)              | `@crosstive/document-picker`        | Swift, Kotlin, and TypeScript | Choosing files from the device and its cloud drives                         |
| [Sharing](/modules/sharing)                             | `@crosstive/sharing`                | Swift, Kotlin, and TypeScript | The system's share sheet for text, links, and files                         |
| [WebBrowser](/modules/web-browser)                      | `@crosstive/web-browser`            | Swift, Kotlin, and TypeScript | An in-app browser, and sign-in that returns to the app                      |
| [StoreReview](/modules/store-review)                    | `@crosstive/store-review`           | Swift and Kotlin              | The store's review prompt and the app's store page                          |
| [Notifications](/modules/notifications)                 | `@crosstive/notifications`          | Swift and Kotlin              | Local notifications, permission, and push tokens                            |
| [FirebaseMessaging](/modules/firebase-messaging)        | `@crosstive/firebase-messaging`     | Swift and Kotlin              | Push messages from Firebase Cloud Messaging                                 |
| [FirebaseCrashlytics](/modules/firebase-crashlytics)    | `@crosstive/firebase-crashlytics`   | Swift and Kotlin              | Crash and error reports in Firebase Crashlytics                             |
| [GoogleMobileAds](/modules/google-mobile-ads)           | `@crosstive/google-mobile-ads`      | Swift and Kotlin              | Ads from Google AdMob, with the consent they need                           |
| [FirebaseAnalytics](/modules/firebase-analytics)        | `@crosstive/firebase-analytics`     | Swift and Kotlin              | Events and user properties in Google Analytics for Firebase                 |
| [Sqlite](/modules/sqlite)                               | `@crosstive/sqlite`                 | Swift, Kotlin, and TypeScript | SQL databases with transactions and migrations                              |
| [Sensors](/modules/sensors)                             | `@crosstive/sensors`                | Swift, Kotlin, and TypeScript | Motion, rotation, air pressure, and steps                                   |
| [Contacts](/modules/contacts)                           | `@crosstive/contacts`               | Swift and Kotlin              | Choosing, reading, and changing the device's contacts                       |
| [Calendar](/modules/calendar)                           | `@crosstive/calendar`               | Swift and Kotlin              | Reading and changing the device's calendars                                 |
| [BarcodeScanner](/modules/barcode-scanner)              | `@crosstive/barcode-scanner`        | Swift, Kotlin, and TypeScript | QR codes and barcodes from the camera or a picture                          |
| [Composer](/modules/composer)                           | `@crosstive/composer`               | Swift and Kotlin              | The system's screens for an email or a text message                         |
| [Print](/modules/print)                                 | `@crosstive/print`                  | Swift, Kotlin, and TypeScript | Printing, and PDF files from HTML                                           |
| [Transfer](/modules/transfer)                           | `@crosstive/transfer`               | Swift, Kotlin, and TypeScript | Downloads and uploads of files with progress and cancel                     |
| [OnDeviceAi](/modules/on-device-ai)                     | `@crosstive/on-device-ai`           | Swift, Kotlin, and TypeScript | Text from the language model built into the device                          |
| [VisualEffects](/modules/visual-effects)                | `@crosstive/visual-effects`         | Swift, Kotlin, and TypeScript | Blur, Liquid Glass, and colors that flow into each other                    |
| [BackgroundTasks](/modules/background-tasks)            | `@crosstive/background-tasks`       | Swift and Kotlin              | JavaScript that runs while the app is closed                                |
| [Camera](/modules/camera)                               | `@crosstive/camera`                 | Swift, Kotlin, TypeScript     | Shows the camera inside the app, takes photos, and records videos           |
| [AppIntegrity](/modules/app-integrity)                  | `@crosstive/app-integrity`          | Swift, Kotlin                 | Proves to your server that a request comes from your app on a real device   |
| [AgeRange](/modules/age-range)                          | `@crosstive/age-range`              | Swift, Kotlin                 | The user's age range from Apple or Google Play                              |
| [SpeechRecognition](/modules/speech-recognition)        | `@crosstive/speech-recognition`     | Swift, Kotlin, TypeScript     | Speech to text, from the microphone or a recording                          |
| [Intents](/modules/intents)                             | `@crosstive/intents`                | Kotlin                        | Screens of the system and of other apps on Android, and their results       |
| [QuickActions](/modules/quick-actions)                  | `@crosstive/quick-actions`          | Swift, Kotlin                 | Actions on the app's icon                                                   |
| [Symbols](/modules/symbols)                             | `@crosstive/symbols`                | Swift                         | Apple's SF Symbols as a view, with their colors and movements               |
| [BackgroundLocation](/modules/background-location)      | `@crosstive/background-location`    | Swift, Kotlin                 | Positions and areas while the app is closed                                 |
| [Maps](/modules/maps)                                   | `@crosstive/maps`                   | Swift, Kotlin, TypeScript     | Maps with markers, routes, and areas, without an API key                    |
| [AppIcon](/modules/app-icon)                            | `@crosstive/app-icon`               | Swift, Kotlin                 | Another icon for the app on the home screen                                 |
| [Controls](/modules/controls)                           | `@crosstive/controls`               | Swift, Kotlin, and TypeScript | The system's slider, segmented control, picker, and menu                    |
| [Passkeys](/modules/passkeys)                           | `@crosstive/passkeys`               | Swift, Kotlin, and TypeScript | Sign in with a passkey instead of a password                                |
| [WebViews](/modules/web-views)                          | `@crosstive/web-views`              | Swift, Kotlin, and TypeScript | Web pages inside the app, with messages both ways and cookies               |
| [DocumentScanner](/modules/document-scanner)            | `@crosstive/document-scanner`       | Swift and Kotlin              | The system's document scanner, with pages as pictures and a PDF             |
| [TextRecognition](/modules/text-recognition)            | `@crosstive/text-recognition`       | Swift and Kotlin              | The text in photos and scans, line by line, read on the device              |
| [Translator](/modules/translator)                       | `@crosstive/translator`             | Swift, Kotlin, and TypeScript | Translation and language detection on the device                            |
| [Zip](/modules/zip)                                     | `@crosstive/zip`                    | Rust                          | Make, open, and read ZIP files, with a password or without                  |
| [ShareReceiver](/modules/share-receiver)                | `@crosstive/share-receiver`         | Swift, Kotlin                 | The app in the share sheet of other apps                                    |
| [Pdf](/modules/pdf)                                     | `@crosstive/pdf`                    | Swift, Kotlin, and TypeScript | PDF files shown in the app, read as text, and saved as pictures             |
| [Bluetooth](/modules/bluetooth)                         | `@crosstive/bluetooth`              | Swift, Kotlin, and TypeScript | Bluetooth Low Energy devices: find, connect, read, write, and watch         |
| [Nfc](/modules/nfc)                                     | `@crosstive/nfc`                    | Swift, Kotlin, and TypeScript | NFC tags: read, write, and send commands                                    |
| [Health](/modules/health)                               | `@crosstive/health`                 | Swift, Kotlin                 | Steps, sleep, workouts, and other data of Apple Health and Health Connect   |
| [LiveActivities](/modules/live-activities)              | `@crosstive/live-activities`        | Swift, Kotlin                 | Live Activities, the Dynamic Island, and Android Live Updates               |
| [Widgets](/modules/widgets)                             | `@crosstive/widgets`                | Swift, Kotlin                 | Widgets on the Home Screen and the Lock Screen, filled from TypeScript      |
| [Updates](/modules/updates)                             | `@crosstive/updates`                | Swift, Kotlin                 | New JavaScript and images without a store release, from your own host       |
| [Diagnostics](/modules/diagnostics)                     | `@crosstive/diagnostics`            | Swift, Kotlin, TypeScript     | Crashes, freezes, start times, and memory of the app people use             |
| [Sockets](/modules/sockets)                             | `@crosstive/sockets`                | Swift, Kotlin                 | TCP, TLS, and UDP for printers, sensors, and other devices                  |
| [LocalDiscovery](/modules/local-discovery)              | `@crosstive/local-discovery`        | Swift, Kotlin                 | Printers, speakers, and other phones on the same network, found by name     |
| [LivePhotos](/modules/live-photos)                      | `@crosstive/live-photos`            | Swift, Kotlin, TypeScript     | Live Photos and Motion Photos, which play while the user presses them       |
| [FirebaseRemoteConfig](/modules/firebase-remote-config) | `@crosstive/firebase-remote-config` | Swift, Kotlin                 | Values from the Firebase console, without a new version of the app          |
| [Calls](/modules/calls)                                 | `@crosstive/calls`                  | Swift, Kotlin                 | Calls of your app that look like the phone's own                            |
| [Payments](/modules/payments)                           | `@crosstive/payments`               | Swift, Kotlin                 | Apple Pay and Google Pay, with their sheets and buttons                     |
| [Alarms](/modules/alarms)                               | `@crosstive/alarms`                 | Swift, Kotlin                 | Alarms and timers that ring like the phone's own clock                      |
| [AppIntents](/modules/app-intents)                      | `@crosstive/app-intents`            | Swift                         | What your app does, in Siri, Shortcuts, Spotlight, and on the Action button |
| [Spotlight](/modules/spotlight)                         | `@crosstive/spotlight`              | Swift                         | What is in your app, in the search of the iPhone and iPad                   |
| [Wifi](/modules/wifi)                                   | `@crosstive/wifi`                   | Swift, Kotlin                 | Wi-Fi networks to save, to join, and to name                                |
| [Foldable](/modules/foldable)                           | `@crosstive/foldable`               | Swift, Kotlin, TypeScript     | How far a folding phone is open, and where its fold lies                    |
| [WalletPasses](/modules/wallet-passes)                  | `@crosstive/wallet-passes`          | Swift, Kotlin                 | Tickets and member cards in Apple Wallet and Google Wallet                  |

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
rather than writing a module of your own. What is left out on purpose is in
[`modules/README.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/README.md).

## Reading a module page

Each page starts with usage and behavior notes written by hand. The
**API reference** below them is generated from the module's Rust spec, so its
signatures, fields, and error codes are the ones the installed package has.
The same reference ships inside each package as `generated/reference.md`.

Short examples use `await` on a line of its own. In an app, put them in an
`async` function, such as the `onPress` of a button: React Native does not run
`await` at the top level of a file.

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
