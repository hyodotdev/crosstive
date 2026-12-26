<p align="center">
  <img src="packages/docs/public/favicon.svg" alt="" width="96" height="96">
</p>

<h1 align="center">Crosstive</h1>

<p align="center">
  Build React Native apps for iOS, Android, Apple TV, and the web.<br>
  Native modules are specified once, in Rust. You never install Rust.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/crosstive"><img src="https://img.shields.io/npm/v/crosstive?color=a83c0d&label=npm" alt="Version on npm"></a>
  <a href="https://crosstive.hyo.dev"><img src="https://img.shields.io/badge/docs-crosstive.hyo.dev-a83c0d" alt="Documentation"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/crosstive?color=a83c0d" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://crosstive.hyo.dev/getting-started"><b>Create an app</b></a> ·
  <a href="https://crosstive.hyo.dev/getting-started/existing-app">Add it to an app</a> ·
  <a href="https://crosstive.hyo.dev/modules">Modules</a> ·
  <a href="https://crosstive.hyo.dev/guides/navigation">Navigation</a> ·
  <a href="https://crosstive.hyo.dev/concepts/how-it-works">How it works</a>
</p>

<p align="center">
  <img src="packages/docs/public/platforms.webp" alt="The example app on an iPhone, an Android phone, in a browser, and on Apple TV, from the same code." width="900">
</p>

> [!NOTE]
> Crosstive is an early release. An API can change in any release before 1.0,
> so install an exact version.

## Quick start

```bash
npx crosstive create my-app
cd my-app
npm install
npx crosstive add kv
npm install
npm run ios
```

`npm run android` runs it on Android, and `npm run web` bundles it for the
browser. Each file under `app/` is a screen:

```tsx
// app/index.tsx
import { useState } from "react";
import { Button } from "react-native";
import { Kv } from "@crosstive/kv";

export default function Home() {
  const [count, setCount] = useState(Number(Kv.get("count") ?? 0));
  const add = () => {
    Kv.set("count", String(count + 1));
    setCount(count + 1);
  };
  return <Button title={`Pressed ${count} times`} onPress={add} />;
}
```

## Why Crosstive?

- **One config file, no native projects to keep.** Every build writes `ios/`,
  `android/`, and `web/` from [`crosstive.json`](https://crosstive.hyo.dev/cli/build)
  and from what the installed modules declare.
- **File-based routing.** [`@crosstive/router`](https://crosstive.hyo.dev/guides/navigation)
  turns your files into stacks, tabs, and links, on React Navigation.
- **Components to start with.** [`@crosstive/ui`](https://crosstive.hyo.dev/ui) has
  buttons, fields, sheets, a calendar, and charts, with a dark mode and your colors.
- **Types that match the device.** The TypeScript you import and the native
  code behind it are generated from one Rust spec.
- **Direct calls.** A module is a C++ TurboModule on the New Architecture, so a
  synchronous member returns its value in the same call.
- **No crash on a platform a module lacks.** Its values are `null` there, its actions
  reject, and the types say so. [Each page](https://crosstive.hyo.dev/modules#platforms)
  names its platforms.
- **A current toolchain.** iOS builds with SwiftPM; only an Apple TV build still
  needs CocoaPods.
- **Ready for AI assistants.** A new app carries their instructions, and the
  docs come as [`llms.txt`](https://crosstive.hyo.dev/llms.txt). See
  [Build with an AI assistant](https://crosstive.hyo.dev/guides/ai-assistants).

Crosstive adds no renderer, dev client, or cloud service to React Native.
[Why Crosstive?](https://crosstive.hyo.dev/why) explains why there is another
framework and when Expo fits better.

## Modules

| Storage and security                                                          |                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`@crosstive/kv`](https://crosstive.hyo.dev/modules/kv)                       | Persistent key-value storage with synchronous reads                       |
| [`@crosstive/file-system`](https://crosstive.hyo.dev/modules/file-system)     | Reading and writing the app's files                                       |
| [`@crosstive/secure-store`](https://crosstive.hyo.dev/modules/secure-store)   | Small secrets, encrypted by the system or the browser                     |
| [`@crosstive/crypto`](https://crosstive.hyo.dev/modules/crypto)               | Digests, encryption, UUIDs, and secure random bytes                       |
| [`@crosstive/sqlite`](https://crosstive.hyo.dev/modules/sqlite)               | SQL databases with transactions and migrations                            |
| [`@crosstive/app-integrity`](https://crosstive.hyo.dev/modules/app-integrity) | Proves to your server that a request comes from your app on a real device |
| [`@crosstive/zip`](https://crosstive.hyo.dev/modules/zip)                     | Make, open, and read ZIP files, with a password or without                |

| Media and sensors                                                                         |                                                                          |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [`@crosstive/audio`](https://crosstive.hyo.dev/modules/audio)                             | Recording, live microphone sound, and playback with lock-screen controls |
| [`@crosstive/media-library`](https://crosstive.hyo.dev/modules/media-library)             | Photo library access and thumbnails on iOS, Apple TV, and Android        |
| [`@crosstive/image-picker`](https://crosstive.hyo.dev/modules/image-picker)               | The system's photo and video picker                                      |
| [`@crosstive/image-manipulator`](https://crosstive.hyo.dev/modules/image-manipulator)     | Smaller, cropped, turned, or mirrored copies of pictures                 |
| [`@crosstive/video-thumbnails`](https://crosstive.hyo.dev/modules/video-thumbnails)       | A picture from one frame of a video                                      |
| [`@crosstive/video-compressor`](https://crosstive.hyo.dev/modules/video-compressor)       | Smaller video files before an upload on iOS and Android                  |
| [`@crosstive/location`](https://crosstive.hyo.dev/modules/location)                       | The device's position and its address                                    |
| [`@crosstive/haptics`](https://crosstive.hyo.dev/modules/haptics)                         | Short taps and vibration patterns                                        |
| [`@crosstive/speech`](https://crosstive.hyo.dev/modules/speech)                           | Reading text aloud with the system's voices                              |
| [`@crosstive/camera`](https://crosstive.hyo.dev/modules/camera)                           | Shows the camera inside the app, takes photos, and records videos        |
| [`@crosstive/speech-recognition`](https://crosstive.hyo.dev/modules/speech-recognition)   | Speech to text, from the microphone or a recording                       |
| [`@crosstive/background-location`](https://crosstive.hyo.dev/modules/background-location) | Positions and areas while the app is closed                              |
| [`@crosstive/maps`](https://crosstive.hyo.dev/modules/maps)                               | Maps with markers, routes, and areas, without an API key                 |
| [`@crosstive/document-scanner`](https://crosstive.hyo.dev/modules/document-scanner)       | The system's document scanner, with pages as pictures and a PDF          |
| [`@crosstive/text-recognition`](https://crosstive.hyo.dev/modules/text-recognition)       | The text in photos and scans, line by line, read on the device           |
| [`@crosstive/live-photos`](https://crosstive.hyo.dev/modules/live-photos)                 | Live Photos and Motion Photos, which play while the user presses them    |

| Device and app                                                                                |                                                                             |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [`@crosstive/device`](https://crosstive.hyo.dev/modules/device)                               | Device model, system version, battery, biometric confirmation               |
| [`@crosstive/application`](https://crosstive.hyo.dev/modules/application)                     | Identifier, version, and build of the installed app                         |
| [`@crosstive/localization`](https://crosstive.hyo.dev/modules/localization)                   | The user's preferred languages                                              |
| [`@crosstive/system-ui`](https://crosstive.hyo.dev/modules/system-ui)                         | The launch screen, the color behind the app, Android's navigation bar       |
| [`@crosstive/apple-authentication`](https://crosstive.hyo.dev/modules/apple-authentication)   | Sign in with Apple, with Apple's own button                                 |
| [`@crosstive/google-sign-in`](https://crosstive.hyo.dev/modules/google-sign-in)               | Sign in with Google on iOS and Android                                      |
| [`@crosstive/kakao-login`](https://crosstive.hyo.dev/modules/kakao-login)                     | Sign in with Kakao on iOS and Android                                       |
| [`@crosstive/naver-login`](https://crosstive.hyo.dev/modules/naver-login)                     | Sign in with Naver on iOS and Android                                       |
| [`@crosstive/tracking-transparency`](https://crosstive.hyo.dev/modules/tracking-transparency) | Apple's tracking permission on iOS and Apple TV                             |
| [`@crosstive/in-app-updates`](https://crosstive.hyo.dev/modules/in-app-updates)               | Updates from Google Play on Android                                         |
| [`@crosstive/clipboard`](https://crosstive.hyo.dev/modules/clipboard)                         | Text, HTML, and pictures on the clipboard                                   |
| [`@crosstive/keep-awake`](https://crosstive.hyo.dev/modules/keep-awake)                       | Keeping the screen on                                                       |
| [`@crosstive/network`](https://crosstive.hyo.dev/modules/network)                             | Whether the device is online, and how                                       |
| [`@crosstive/brightness`](https://crosstive.hyo.dev/modules/brightness)                       | The screen's brightness on iOS and Android                                  |
| [`@crosstive/screen-orientation`](https://crosstive.hyo.dev/modules/screen-orientation)       | Which way the screen is turned, and locking it                              |
| [`@crosstive/screen-capture`](https://crosstive.hyo.dev/modules/screen-capture)               | Hiding the screen from captures, and turning a view into a picture          |
| [`@crosstive/sensors`](https://crosstive.hyo.dev/modules/sensors)                             | Motion, rotation, air pressure, and steps                                   |
| [`@crosstive/contacts`](https://crosstive.hyo.dev/modules/contacts)                           | Choosing, reading, and changing the device's contacts                       |
| [`@crosstive/calendar`](https://crosstive.hyo.dev/modules/calendar)                           | Reading and changing the device's calendars                                 |
| [`@crosstive/background-tasks`](https://crosstive.hyo.dev/modules/background-tasks)           | JavaScript that runs while the app is closed                                |
| [`@crosstive/age-range`](https://crosstive.hyo.dev/modules/age-range)                         | The user's age range from Apple or Google Play                              |
| [`@crosstive/intents`](https://crosstive.hyo.dev/modules/intents)                             | Screens of the system and of other apps on Android, and their results       |
| [`@crosstive/quick-actions`](https://crosstive.hyo.dev/modules/quick-actions)                 | Actions on the app's icon                                                   |
| [`@crosstive/app-icon`](https://crosstive.hyo.dev/modules/app-icon)                           | Another icon for the app on the home screen                                 |
| [`@crosstive/passkeys`](https://crosstive.hyo.dev/modules/passkeys)                           | Sign in with a passkey instead of a password                                |
| [`@crosstive/health`](https://crosstive.hyo.dev/modules/health)                               | Steps, sleep, workouts, and other data of Apple Health and Health Connect   |
| [`@crosstive/updates`](https://crosstive.hyo.dev/modules/updates)                             | New JavaScript and images without a store release, from your own host       |
| [`@crosstive/diagnostics`](https://crosstive.hyo.dev/modules/diagnostics)                     | Crashes, freezes, start times, and memory of the app people use             |
| [`@crosstive/calls`](https://crosstive.hyo.dev/modules/calls)                                 | Calls of your app that look like the phone's own                            |
| [`@crosstive/payments`](https://crosstive.hyo.dev/modules/payments)                           | Apple Pay and Google Pay, with their sheets and buttons                     |
| [`@crosstive/app-intents`](https://crosstive.hyo.dev/modules/app-intents)                     | What your app does, in Siri, Shortcuts, Spotlight, and on the Action button |
| [`@crosstive/spotlight`](https://crosstive.hyo.dev/modules/spotlight)                         | What is in your app, in the search of the iPhone and iPad                   |
| [`@crosstive/wifi`](https://crosstive.hyo.dev/modules/wifi)                                   | Wi-Fi networks to save, to join, and to name                                |
| [`@crosstive/foldable`](https://crosstive.hyo.dev/modules/foldable)                           | How far a folding phone is open, and where its fold lies                    |

| Views                                                                             |                                                               |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [`@crosstive/image`](https://crosstive.hyo.dev/modules/image)                     | A cached picture view with placeholders and animated formats  |
| [`@crosstive/video`](https://crosstive.hyo.dev/modules/video)                     | A video player view for files and streams                     |
| [`@crosstive/date-picker`](https://crosstive.hyo.dev/modules/date-picker)         | The system's date and time pickers                            |
| [`@crosstive/barcode-scanner`](https://crosstive.hyo.dev/modules/barcode-scanner) | QR codes and barcodes from the camera or a picture            |
| [`@crosstive/visual-effects`](https://crosstive.hyo.dev/modules/visual-effects)   | Blur, Liquid Glass, and colors that flow into each other      |
| [`@crosstive/symbols`](https://crosstive.hyo.dev/modules/symbols)                 | Apple's SF Symbols as a view, with their colors and movements |
| [`@crosstive/controls`](https://crosstive.hyo.dev/modules/controls)               | The system's slider, segmented control, picker, and menu      |
| [`@crosstive/web-views`](https://crosstive.hyo.dev/modules/web-views)             | Web pages inside the app, with messages both ways and cookies |

| Sharing and files                                                                 |                                                                 |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [`@crosstive/document-picker`](https://crosstive.hyo.dev/modules/document-picker) | Choosing files from the device and its cloud drives             |
| [`@crosstive/sharing`](https://crosstive.hyo.dev/modules/sharing)                 | The system's share sheet for text, links, and files             |
| [`@crosstive/web-browser`](https://crosstive.hyo.dev/modules/web-browser)         | An in-app browser, and sign-in that returns to the app          |
| [`@crosstive/store-review`](https://crosstive.hyo.dev/modules/store-review)       | The store's review prompt and the app's store page              |
| [`@crosstive/composer`](https://crosstive.hyo.dev/modules/composer)               | The system's screens for an email or a text message             |
| [`@crosstive/print`](https://crosstive.hyo.dev/modules/print)                     | Printing, and PDF files from HTML                               |
| [`@crosstive/transfer`](https://crosstive.hyo.dev/modules/transfer)               | Downloads and uploads of files with progress and cancel         |
| [`@crosstive/share-receiver`](https://crosstive.hyo.dev/modules/share-receiver)   | The app in the share sheet of other apps                        |
| [`@crosstive/pdf`](https://crosstive.hyo.dev/modules/pdf)                         | PDF files shown in the app, read as text, and saved as pictures |

| Notifications and Firebase                                                                      |                                                                        |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [`@crosstive/notifications`](https://crosstive.hyo.dev/modules/notifications)                   | Local notifications, permission, and push tokens                       |
| [`@crosstive/firebase-messaging`](https://crosstive.hyo.dev/modules/firebase-messaging)         | Push messages from Firebase Cloud Messaging                            |
| [`@crosstive/firebase-crashlytics`](https://crosstive.hyo.dev/modules/firebase-crashlytics)     | Crash and error reports in Firebase Crashlytics                        |
| [`@crosstive/firebase-analytics`](https://crosstive.hyo.dev/modules/firebase-analytics)         | Events and user properties in Google Analytics for Firebase            |
| [`@crosstive/live-activities`](https://crosstive.hyo.dev/modules/live-activities)               | Live Activities, the Dynamic Island, and Android Live Updates          |
| [`@crosstive/widgets`](https://crosstive.hyo.dev/modules/widgets)                               | Widgets on the Home Screen and the Lock Screen, filled from TypeScript |
| [`@crosstive/firebase-remote-config`](https://crosstive.hyo.dev/modules/firebase-remote-config) | Values from the Firebase console, without a new version of the app     |
| [`@crosstive/alarms`](https://crosstive.hyo.dev/modules/alarms)                                 | Alarms and timers that ring like the phone's own clock                 |

| Ads                                                                                   |                                                   |
| ------------------------------------------------------------------------------------- | ------------------------------------------------- |
| [`@crosstive/google-mobile-ads`](https://crosstive.hyo.dev/modules/google-mobile-ads) | Ads from Google AdMob, with the consent they need |

| On-device AI                                                                |                                                    |
| --------------------------------------------------------------------------- | -------------------------------------------------- |
| [`@crosstive/on-device-ai`](https://crosstive.hyo.dev/modules/on-device-ai) | Text from the language model built into the device |
| [`@crosstive/translator`](https://crosstive.hyo.dev/modules/translator)     | Translation and language detection on the device   |

| Nearby devices                                                                    |                                                                         |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [`@crosstive/bluetooth`](https://crosstive.hyo.dev/modules/bluetooth)             | Bluetooth Low Energy devices: find, connect, read, write, and watch     |
| [`@crosstive/nfc`](https://crosstive.hyo.dev/modules/nfc)                         | NFC tags: read, write, and send commands                                |
| [`@crosstive/sockets`](https://crosstive.hyo.dev/modules/sockets)                 | TCP, TLS, and UDP for printers, sensors, and other devices              |
| [`@crosstive/local-discovery`](https://crosstive.hyo.dev/modules/local-discovery) | Printers, speakers, and other phones on the same network, found by name |

| Accounts, payments, and privacy                                               |                                                            |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [`@crosstive/wallet-passes`](https://crosstive.hyo.dev/modules/wallet-passes) | Tickets and member cards in Apple Wallet and Google Wallet |

Other React Native libraries work too; see
[Use other libraries](https://crosstive.hyo.dev/guides/libraries).

## How it works

A module's contract is a Rust trait, and TypeScript, C++ (JSI), Swift, and
Kotlin are generated from it.

<p align="center">
  <img src="packages/docs/public/diagrams/two-calls.svg" alt="Kv.get and Localization.locales both go from your code to generated C++. Kv.get then runs Rust; Localization.locales runs Swift or Kotlin." width="460">
</p>

A module with logic of its own, such as `kv`, is written once in Rust, and runs
as WebAssembly on the web. One that wraps a platform API, such as
`localization`, is written in Swift, Kotlin, and TypeScript against the same
contract. Both ship ready to use, so only someone who changes a module's Rust
code needs the Rust toolchain.

## Contributing

```bash
git clone https://github.com/hyodotdev/crosstive.git
cd crosstive
bun install
```

[CONTRIBUTING.md](CONTRIBUTING.md) lists the tools and the checks for each kind
of change, and [AGENTS.md](AGENTS.md) the project's rules.

| Path         | Contents                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------- |
| `crates/`    | Rust workspace: public crate, macros, IR, code generator, runtime, CLI                      |
| `packages/`  | npm launcher, platform runtimes, router, components, app template, conformance suites, docs |
| `modules/`   | The official modules                                                                        |
| `specs/`     | Module spec convention, compatibility baseline, generator fixtures                          |
| `apps/`      | The example app, which also checks every module on a device, and the component examples     |
| `plugins/`   | Claude Code and Codex plugin for app developers                                             |
| `knowledge/` | Project rules, references, and [why each design was chosen](knowledge/decisions/)           |
| `scripts/`   | Repository-wide automation and audits                                                       |

## License

Crosstive is available under the [MIT license](LICENSE). A package that holds a
binary lists the licenses of the code inside it in `THIRD_PARTY_NOTICES.md`.
