# @crosstive/conformance

The behavior of every official module, written as data, and the runners that
check an implementation against it. The same suite runs as a Rust test, on the
iOS simulator, and on an Android device.

**Owner:** `packages/conformance`. **Status:** first version, not published. The
suite format is [ADR 0010](../../knowledge/decisions/0010-conformance-suites-as-data.md).

## Layout

| Path                   | Contents                                                            |
| ---------------------- | ------------------------------------------------------------------- |
| `suites/<module>.json` | The behavior of one module: cases, each a list of steps             |
| `src/`                 | TypeScript runner; `apps/example` runs it on a device               |
| `rust/`                | `crosstive-conformance`: runs a suite against a Rust implementation |
| `scripts/report.mjs`   | Turns a device log into a report                                    |

## Suites

```json
{
  "module": "Kv",
  "cases": [
    {
      "name": "remove reports whether a value was removed",
      "steps": [
        { "call": "clear" },
        { "call": "set", "args": ["a", "1"] },
        { "call": "remove", "args": ["a"], "returns": true },
        { "call": "remove", "args": ["a"], "returns": false }
      ]
    }
  ]
}
```

A step is one of:

| Step                                               | Passes when                                           |
| -------------------------------------------------- | ----------------------------------------------------- |
| `{"call", "args"?}`                                | The member returns                                    |
| `{"call", "args"?, "returns": pattern}`            | The result matches the pattern                        |
| `{"call", "args"?, "throws": {"code", ...fields}}` | It throws an error with that code and matching fields |
| `{"event", "within": ms, "emits": pattern}`        | A listener receives a matching event within the time  |
| `{"wait": ms}`                                     | Always; the case pauses, so a recording gets a length |

A call step with `"saves": "name"` keeps its result for the later steps of
its case, which pass it, or one of its fields, as an argument or expect it in
`returns`: `{"$saved": "name"}` or `{"$saved": "name.field"}`. A case that records a file
and then plays it reads the file's URI this way.

`call` and `event` name the member as TypeScript spells it. Values have the
shape JavaScript sees. Bytes and 64-bit integers have no JSON form, so they
are written as objects:

| Pattern                                | Matches                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| any JSON value                         | An equal value; an object must have the same keys                                   |
| `{"$bytes": "ab01"}`                   | An `ArrayBuffer` with these bytes; also an argument                                 |
| `{"$bytes": "ab01", "as": "DataView"}` | Argument only: a `Uint8Array`, `Uint16Array`, `Float32Array`, or `DataView` of them |
| `{"$bigint": "18446744073709551615"}`  | A `bigint`; also an argument                                                        |
| `{"$type": "string"}`                  | Any `string`, `number`, `boolean`, `bigint`, or `bytes`; `"length"` narrows `bytes` |
| `{"$unordered": [...]}`                | An array with these elements in any order                                           |
| `{"$contains": [...]}`                 | An array with at least these elements                                               |
| `{"$contains": {...}}`                 | An object with at least these fields                                                |
| `{"$contains": "text"}`                | A string with this text in it                                                       |
| `{"$oneOf": [...]}`                    | A value that matches any of the patterns                                            |

A case can be limited with two fields:

- `"platforms": ["ios"]`: the case applies to these platforms only. On another
  platform it does not exist.
- `"needs": ["biometric-match"]`: the case needs the device in a state that
  the host must arrange. A host that does not arrange it reports the case as
  **blocked**, never as passed.

| Need                        | The host arranges                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `ad-click`                  | The user touches the ad                                                                    |
| `ad-closed`                 | The user closes the full-screen ad                                                         |
| `ad-revenue`                | Google reports revenue for the ad                                                          |
| `ad-watched`                | The user watches the rewarded ad to its end                                                |
| `admob-app-id`              | The AdMob app id is set                                                                    |
| `admob-app-id-missing`      | The app sets no AdMob app id                                                               |
| `age-services`              | Apple or Google Play tells what the law asks of the app                                    |
| `age-shared`                | The user shares an age range with the app                                                  |
| `alarms`                    | The device has alarms for apps, and the user allowed them                                  |
| `alarms-missing`            | The device has none, such as an iPhone before iOS 26                                       |
| `apns`                      | The app is signed for push and Apple answers with a token                                  |
| `apns-missing`              | The app is not signed for push                                                             |
| `app-attest`                | The host is a device with App Attest, and Apple can be reached                             |
| `app-closes`                | The host expects the app to close, and starts it again                                     |
| `app-intents`               | The app lists `OrderDrink` and `OpenOrders` in `crosstive.json`, from iOS 16               |
| `app-intents-ask`           | Someone runs `OrderDrink` with tea in the Shortcuts app                                    |
| `app-intents-donate`        | A team signed the app, which a build for the simulator is not                              |
| `app-intents-missing`       | The iPhone has a system before iOS 16                                                      |
| `apple-account`             | An Apple account is signed in, and the user accepts                                        |
| `area-crossed`              | The device enters the area while the case runs                                             |
| `attested-keys`             | The device has hardware that attests keys                                                  |
| `background-run`            | The system runs the task in the background                                                 |
| `barcode-pictures`          | `values["qr-picture"]` and `values["upc-a-picture"]` are pictures of codes                 |
| `barometer`                 | The device has a barometer                                                                 |
| `battery-changes`           | The battery level changes while the case runs                                              |
| `biometric-match`           | A biometric is enrolled and matches when the prompt shows                                  |
| `biometric-none-enrolled`   | The device has a biometric sensor and nothing enrolled                                     |
| `bluetooth`                 | The device has Bluetooth, turned on, and the user allows it                                |
| `bluetooth-cancelled`       | The user closes the browser's list of devices                                              |
| `bluetooth-device`          | A Bluetooth Low Energy device announces itself nearby                                      |
| `bluetooth-missing`         | The device or browser has no Bluetooth                                                     |
| `bluetooth-sensor`          | `values["bluetooth-sensor"]` is the ID of a heart rate sensor nearby, which goes away      |
| `bluetooth-switched`        | The host turns Bluetooth off while the case waits                                          |
| `brightness-change`         | The host changes the brightness while the case waits                                       |
| `broken-picture`            | `values["broken-picture"]` is the `file://` URI of the first half of a JPEG                |
| `calendar`                  | The app may change the calendars, and one is writable. Not a person's device               |
| `calendar-denied`           | The user refused the calendars                                                             |
| `call-answer`               | The user answers a call that rings while the case waits, from the phone's own screen       |
| `call-hang-up`              | The user ends or refuses a call while the case waits                                       |
| `call-hold`                 | The system puts a call on hold while the case waits, such as for a phone call              |
| `call-mute`                 | The user turns the microphone off on the phone's own call screen                           |
| `call-push`                 | iOS: the app is signed for push and has the `voip` background mode                         |
| `call-sound`                | A call connects while the case waits                                                       |
| `calls`                     | The device shows calls of apps                                                             |
| `calls-stay`                | Calls go on: not in the iOS simulator, which has no call screen and soon ends them         |
| `camera-allowed`            | The user allows the camera                                                                 |
| `camera-closed`             | The user closes the camera without a picture                                               |
| `camera-missing`            | The device has no camera                                                                   |
| `camera-photo`              | The user takes a photo                                                                     |
| `camera-video`              | The user takes a video                                                                     |
| `clipboard-change`          | Another app or the host changes the clipboard while the case waits                         |
| `clipboard-read`            | The user allows the paste, where the system asks                                           |
| `compass`                   | The device has a compass                                                                   |
| `consent-answer`            | The user answers the consent form                                                          |
| `contact-cancelled`         | The user closes the list of contacts                                                       |
| `contact-picked`            | The user chooses a contact with one phone and nothing else                                 |
| `contact-saved`             | The user saves the form for a new contact                                                  |
| `contacts`                  | The app may change the contacts. Not a person's device                                     |
| `contacts-change`           | Another app changes a contact within 20 seconds                                            |
| `contacts-denied`           | The user refused the contacts                                                              |
| `crashed-last-run`          | The run before this one ended in a crash                                                   |
| `date-cancelled`            | The user closes the picker without confirming                                              |
| `date-picked`               | The user confirms the picker without changing it                                           |
| `document-cancelled`        | The user closes the file browser                                                           |
| `document-file`             | `values.document` is the `file://` URI of a PDF                                            |
| `document-picked`           | The user chooses one PDF                                                                   |
| `document-saved`            | The user saves the offered file                                                            |
| `empty-search`              | Everything the app added to the search may go                                              |
| `event-cancelled`           | The user closes the form for a new event                                                   |
| `event-saved`               | The user saves the form for a new event into the default calendar                          |
| `fcm-message`               | The host sends a Firebase message to the registered installation                           |
| `firebase`                  | The Firebase keys are set                                                                  |
| `firebase-missing`          | The app sets no Firebase keys                                                              |
| `firebase-parameters`       | The Firebase project has the parameters that the suite names                               |
| `firebase-publish-in-case`  | Somebody publishes a change in the Firebase console while the case waits                   |
| `firebase-register-in-case` | The Firebase keys are set and the device reaches Firebase                                  |
| `foldable`                  | The phone folds                                                                            |
| `foldable-bend`             | The user bends the phone while the case waits                                              |
| `google-account`            | The Google client IDs are set, and a person signs in                                       |
| `google-client-id-missing`  | The Android app sets an empty Google client ID                                             |
| `google-play`               | Google Play installed the app                                                              |
| `health`                    | The user allowed every kind of health data; the case writes and removes its own            |
| `health-denied`             | The user refused the app's health data                                                     |
| `health-history`            | The app may read health data older than 30 days, as always on iOS                          |
| `health-missing`            | The device keeps no health data that apps can use                                          |
| `health-settings`           | Android: Health Connect may open over the app                                              |
| `icon-alerts`               | The user closes the notice of iOS about the new icon                                       |
| `inspector-closed`          | The user closes the ad inspector                                                           |
| `kakao-account`             | The Kakao app key is set, and a person signs in                                            |
| `kakao-app-key`             | The Kakao app key is set                                                                   |
| `kakao-app-key-missing`     | The Android app sets an empty Kakao app key                                                |
| `kakao-shipping-address`    | The Kakao account has a default shipping address                                           |
| `light-sensor`              | The device has a light sensor                                                              |
| `live-activities`           | The user allows live activities, and the app is in front                                   |
| `live-activities-denied`    | The user refused live activities, or notifications on Android                              |
| `live-activities-push`      | iOS: the app is signed for push, on a device that reaches Apple                            |
| `live-activities-removed`   | A person swipes the live activity away while the case waits                                |
| `live-activities-system`    | The device is new enough for live activities, from iOS 16.2                                |
| `local-network`             | The app may look around a network that carries multicast                                   |
| `location`                  | The app may read the location, and the device has one                                      |
| `location-always`           | The user allowed the location all the time                                                 |
| `location-denied`           | The user refused the location                                                              |
| `location-off`              | Location gets turned off while the case runs                                               |
| `mail-closed`               | The user closes the email without sending it                                               |
| `mail-unavailable`          | The device has no app or account for email                                                 |
| `microphone`                | The app may record from a microphone                                                       |
| `microphone-allowed`        | The user allows the microphone                                                             |
| `microphone-denied`         | The user refused the microphone                                                            |
| `motion-sensors`            | The device has an accelerometer, a gyroscope, and a magnetometer                           |
| `naver-account`             | The Naver client ID is set, and a person signs in                                          |
| `naver-client-id`           | The Naver client ID is set                                                                 |
| `naver-client-id-missing`   | The Android app sets an empty Naver client ID                                              |
| `network-change`            | The host turns the network off or on while the case waits                                  |
| `nfc-card`                  | The user holds a card with ISO 7816 commands to the device                                 |
| `nfc-missing`               | The device or browser cannot read NFC tags                                                 |
| `nfc-settings`              | Android: a device with NFC, whose settings may open over the app                           |
| `no-user-activation`        | Web: the case runs before anyone taps the page                                             |
| `no-wifi-join`              | The iOS simulator, which has no Wi-Fi                                                      |
| `not-foldable`              | The device does not fold                                                                   |
| `notification-arrival`      | A notification arrives while the app is open                                               |
| `notification-settings`     | The user returns from the notification settings                                            |
| `notification-tap`          | The user taps the notification the case posts                                              |
| `notifications`             | The app may post notifications                                                             |
| `offline`                   | The device has no network                                                                  |
| `on-device-answer`          | A `generate` is writing its answer when the case starts                                    |
| `on-device-answers`         | `generate` answers here. The simulator of iOS 26.5 has no safety model, so it fails there  |
| `on-device-cancel`          | The host calls `OnDeviceAi.cancel()` at the first `textChanged`                            |
| `on-device-model`           | The device has a language model that is ready                                              |
| `on-device-model-download`  | The model is not downloaded, and a person starts `OnDeviceAi.prepare()`                    |
| `on-device-model-missing`   | The device has no language model, or it is turned off                                      |
| `online`                    | The device reaches the internet                                                            |
| `orientation-lock`          | The device applies a lock: not an iPad that shows apps side by side                        |
| `page-close`                | The user closes the page the case opens                                                    |
| `page-without-interaction`  | Web: the case runs before anyone taps the page                                             |
| `passkeys`                  | The device can use passkeys                                                                |
| `payment-closed`            | The user closes the payment sheet without paying                                           |
| `pdf-files`                 | `values` has `pdf-file`, five pages, and `pdf-locked`, its fourth with the password `tide` |
| `pdf-text`                  | The device reads the text of a PDF and opens a locked one                                  |
| `photo-choice`              | The user chooses a photo, and accepts the crop                                             |
| `photo-delete`              | The user confirms deleting a photo the run saved                                           |
| `photo-delete-declined`     | The user declines deleting a photo. iOS, or Android 11 or later                            |
| `photo-saving`              | The run may add to the photo library, and leaves a photo and a video there                 |
| `photos`                    | The app may read the photos, and the library has one                                       |
| `photos-not-asked`          | The app never asked for the photos, or the user refused them                               |
| `picture`                   | `values.picture` is the `file://` URI of a picture                                         |
| `play-update`               | Google Play installed the app and has a newer version                                      |
| `print-closed`              | The user closes the print screen                                                           |
| `print-saved`               | The user saves the page as a PDF                                                           |
| `proximity-sensor`          | The device tells when something is close to its front                                      |
| `quick-action-chosen`       | The user chooses the quick action the case set                                             |
| `recording-interruption`    | A call or similar ends the recording while the case runs, and is over 8 seconds later      |
| `redirect-page`             | `values["redirect-page"]` is a page that redirects to the app at once                      |
| `returns-to-app`            | The host brings the user back to the app from another screen                               |
| `rotation`                  | The host turns an upright phone on its side and back, 3 seconds apart                      |
| `scan-finished`             | The user scans one page                                                                    |
| `scan-left`                 | The user closes the document scanner                                                       |
| `screen-brightness`         | A real screen, so a set brightness reads back exactly                                      |
| `screen-recording`          | A screen recording or mirroring starts within 30 seconds                                   |
| `screen-wake-lock`          | The browser grants a screen wake lock                                                      |
| `screenshot`                | A screenshot is taken while the case waits                                                 |
| `search-continue`           | The user types in Spotlight and taps Search in App                                         |
| `search-tap`                | The user taps an item of the app in Spotlight                                              |
| `share-sheet-closed`        | The user closes the share sheet without choosing                                           |
| `share-target`              | The user chooses an app in the share sheet                                                 |
| `shared-picture`            | The host shares one picture to the app after the case starts                               |
| `shared-text`               | The host shares `Read (https://crosstive.hyo.dev/).` to the app after the case starts      |
| `simulator`                 | The host is the iOS simulator                                                              |
| `speech-engine`             | The device has a speech engine with a voice                                                |
| `speech-heard`              | The host calls `SpeechRecognition.listen()` and someone speaks                             |
| `speech-stop`               | The host calls `Speech.stop()` about a second into the case                                |
| `speech-words`              | The voice that reads reports each word it reaches                                          |
| `store-page`                | The device can open the store page                                                         |
| `text-closed`               | The user closes the text message without sending it                                        |
| `text-picture`              | `values["text-picture"]` is a picture that says `Open daily` and, below it, `Exit 24`      |
| `text-unavailable`          | The device sends no text messages                                                          |
| `tracking-answer`           | The user answers the tracking prompt                                                       |
| `transfer-cancel`           | The host cancels `conformance-cancel` after a second                                       |
| `transfer-progress`         | The host downloads as `conformance-progress` while the case listens                        |
| `transfer-resume`           | The host cancels `conformance-resume` at its first progress, once                          |
| `transfer-running`          | A download that never ends runs as `conformance-running`                                   |
| `translator`                | A translator is there: iOS 18 on a device, Android, or a browser whose own one answers     |
| `translator-download`       | The host is online, and the user accepts the download of Spanish                           |
| `update-notice`             | The user acknowledges the notice                                                           |
| `updates`                   | The app has `updates` in `crosstive.json`, and runs its own JavaScript                     |
| `updates-host`              | `updates.url` answers, and has an update that is newer than the app                        |
| `updates-new`               | The app lacks that update, and the host calls `download` when the case starts              |
| `updates-restart`           | The host expects JavaScript to start again, which ends the run                             |
| `video`                     | `values.video` is the URI of a short video                                                 |
| `video-camera-missing`      | The device has no camera that records video, as an iOS simulator                           |
| `video-cancel`              | The host calls `VideoCompressor.cancel()` at the first `progressed`                        |
| `video-compression`         | The host starts compressing `values.video` in `onStart`                                    |
| `walking`                   | The user allows the motion data and walks                                                  |
| `wallet`                    | The device has Apple Pay or Google Pay                                                     |
| `wallet-card`               | The user pays with a test card                                                             |
| `wallet-passes`             | The device has Apple Wallet or Google Wallet                                               |
| `wallet-setup`              | iOS: Apple Wallet may open over the app                                                    |
| `widgets`                   | The app lists a widget `Water` in `crosstive.json`, from iOS 16                            |
| `widgets-screen`            | The launcher's question may cover the app                                                  |
| `wifi-join`                 | The device can join networks: an iPhone, or Android 11                                     |
| `wifi-lost`                 | The joined network goes away while the case waits                                          |
| `wifi-name`                 | The device is on Wi-Fi, and the app may know the exact location                            |
| `wifi-tap`                  | The network `AndroidWifi` is near, and the user allows it                                  |
| `zip-files`                 | `values` has `zip-folder`, a folder `conformance-zip` with `letter.txt`, and paths to use  |
| `zip-progress`              | The host packs `zip-folder` a second after the case starts                                 |

A host that acts during a case, such as by placing a call, passes `onStart`,
which receives each case before it runs. `values` gives every case named values
it reads with `$saved`, such as `broken-sound`, the URI of that sound.

## Running A Suite

- **Rust:** a rust-kind module has `rust/tests/conformance.rs`, which maps each
  member name to a call on the implementation and passes it to
  `crosstive_conformance::run`. `cargo test` runs it.
- **Device:** `apps/example` calls `runSuite(suite, module, host)` for each
  module. Run it with `bun run check:ios` or `bun run check:android` in
  [`apps/example`](../../apps/example/README.md).

The Rust runner skips cases with `needs` and supports `call` steps only.

## Reports

With `CROSSTIVE_REPORT_DIR` set, a device run writes
`conformance-<platform>.json`: every case with `pass`, `fail`, or `blocked`,
the device, and the versions it verified: `suiteVersion` (this package),
`runtimeVersion` and `specVersion` (`crosstive-versions.json`), and each
module's version. A result without those versions is not accepted as
conformance.

## Adding A Module

1. Write `suites/<module>.json` with at least one step per member, and export
   it from `src/suites.ts`. A module whose trait is empty has only views, which
   no step can call: `apps/example/src/viewFixtures.tsx` checks it by drawing
   each view.
2. For a rust-kind module, add `rust/tests/conformance.rs`.
3. Run the suite in `apps/example/src/conformance.ts`.

`bun run audit:parity` fails for a member with no step.
