---
title: Upgrade to 0.3
description: Every name that changed in Crosstive 0.3, module by module, and the few values to check by hand.
---

In 0.3 one meaning has one word in every module: a permission is asked for with
`requestPermission`, a wrong value fails with `invalid-input`, and time is in milliseconds. TypeScript finds almost every place to change.

## What to do

**1. Upgrade** as [always](/guides/upgrading#upgrade-crosstive), and build the app again.

**2. Let TypeScript list the old names**, and change each to the one in the
[tables below](#every-change):

```bash
npx tsc --noEmit
```

**3. Check these by hand.** The name is the same, so TypeScript cannot see them:

| Call                                                    | Change                                                                                                     |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `moveTo` and `showPoints` of a [MapView](/modules/maps) | The duration is in milliseconds, no longer seconds                                                         |
| `FirebaseAnalytics.setSessionTimeout`                   | Takes milliseconds, no longer seconds                                                                      |
| `FirebaseCrashlytics.setUserId("")`                     | Pass `null` to clear the user                                                                              |
| Live activities that a server updates by push           | The content has [new names](/modules/live-activities#change-it-from-a-server) in the server's messages too |

**4. Search your code for the old names of the options you pass**, also in TypeScript. It names
a wrong field only where you write the object in the call. An option that comes from a variable, a
spread, or a `map` passes unseen, and the module ignores it:

```ts
const faces = days.map((day) => ({ fromMs: day.start, rows: day.rows }));
await Widgets.show("Today", faces); // No error, but the field is `from` now.
```

Where a name changed from seconds to milliseconds, change the number too: `seek(id, 10)` of
[Audio](/modules/audio) is `seekTo(id, 10_000)`. In plain JavaScript, search for every old name in the tables.

**5. Build the web app again**, if you have one. Two builds that passed before can stop now:

- `icon` is also the icon of the browser's tab, so a web build needs the
  [same square PNG](/cli/build#icons) as iOS and Android do.
- With `web.output` set to `server`, the build draws the start page once. What that page needs from
  the environment, such as a variable or an API, has to be there while you build.

## The rules behind the names

| Meaning                                             | Always                                                                                         |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| May the app use it?                                 | `permission()` tells, `requestPermission()` asks, where the system lets an app do each         |
| Does the device have it?                            | `isAvailable()`; a call without it fails with `unavailable`                                    |
| The app is not on screen, or a call is already open | `busy`                                                                                         |
| A value of the call is wrong                        | `invalid-input`; `message` says which one                                                      |
| A file is missing or damaged                        | `unreadable`                                                                                   |
| The server cannot be reached                        | `network`; a picture shown with something stays `unreadable`                                   |
| Anything else the system reports                    | `failed`; `message` says what                                                                  |
| The user closed a sheet                             | An answer, not an error: `null`, `false`, or an empty list                                     |
| A moment                                            | Milliseconds since 1970, as `Date.now()`; the name ends in `At`, or is `at`, `from`, `to`      |
| A length of time                                    | Milliseconds; the name ends in `Ms`. One in minutes ends in `Minutes`, such as `snoozeMinutes` |
| A picture                                           | `imageUri`; an SF Symbol of iOS is `symbolIOS`                                                 |
| Not known                                           | `null`, never `0`                                                                              |
| Works on one platform only                          | The name ends in `IOS`, `Android`, `Web`, or `TVOS`                                            |

A failure that was `failed` before may have a code of its own now, such as `busy` or
`invalid-input`. Code that handles `failed` as "anything else" keeps working.

## Every change

A module that is not here kept all its names.

### [AgeRange](/modules/age-range)

| Before                | Now                      | Where      |
| --------------------- | ------------------------ | ---------- |
| `"not-visible"`       | `"busy"`                 | Error code |
| `"invalid-ages"`      | `"invalid-input"`        | Error code |
| `"unsupported"`       | `"unavailable"`          | Error code |
| `"try-later"`         | `"network"`              | Error code |
| `changeApproval`      | `changeApprovalAndroid`  | `UserAge`  |
| `installId`           | `installIdAndroid`       | `UserAge`  |
| `limitsCommunication` | `limitsCommunicationIOS` | `UserAge`  |

- `limitsCommunicationIOS` is `null` on Android, no longer `false`.

### [Alarms](/modules/alarms)

| Before               | Now                   | Where      |
| -------------------- | --------------------- | ---------- |
| `startTimer()`       | `setTimer()`          |            |
| `ringsAtMs`          | `ringsAt`             | `SetAlarm` |
| `"not-allowed"`      | `"permission-denied"` | Error code |
| `"no-such-alarm"`    | `"not-found"`         | Error code |
| `"sound-unreadable"` | `"unreadable"`        | Error code |

- `setTimer` takes milliseconds, `startTimer` took seconds.

### [AppIcon](/modules/app-icon)

| Before          | Now      | Where      |
| --------------- | -------- | ---------- |
| `"not-visible"` | `"busy"` | Error code |

### [AppIntegrity](/modules/app-integrity)

| Before          | Now                                          | Where      |
| --------------- | -------------------------------------------- | ---------- |
| `available()`   | `isAvailable()`                              |            |
| `"unsupported"` | `"unavailable"`                              | Error code |
| `"try-later"`   | `"network"`                                  | Error code |
| `"failed"`      | `"invalid-input"` for a wrong project number | Error code |

### [AppIntents](/modules/app-intents)

| Before          | Now             | Where      |
| --------------- | --------------- | ---------- |
| `"unsupported"` | `"unavailable"` | Error code |

### [AppleAuthentication](/modules/apple-authentication)

| Before          | Now       | Where             |
| --------------- | --------- | ----------------- |
| `user`          | `id`      | `AppleCredential` |
| `identityToken` | `idToken` | `AppleCredential` |

- On Android, an `android` option that is missing or wrong fails with `invalid-input`, no longer `not-configured`.

### [Audio](/modules/audio)

| Before                         | Now                                                   | Where                                                                                                |
| ------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `requestRecordingPermission()` | `requestPermission()`                                 |                                                                                                      |
| `recordingPermission()`        | `permission()`                                        |                                                                                                      |
| `MicrophoneAccess`             | `MicrophonePermission`                                |                                                                                                      |
| `onRecordingProgress`          | `onRecordingProgressed`                               |                                                                                                      |
| `seek()`                       | `seekTo()`                                            |                                                                                                      |
| `maxDuration`                  | `maxDurationMs`                                       | `RecordingOptions`; was in seconds                                                                   |
| `duration`                     | `durationMs`                                          | `Recording`, `RecordingProgress`, `RecordingInterruption`, `Sound`, `PlaybackStatus`; was in seconds |
| `skipSeconds`                  | `skipMs`                                              | `ControlOptions`; was in seconds                                                                     |
| `backgroundNotification`       | `backgroundNotificationAndroid`                       | `RecordingOptions`                                                                                   |
| `position`                     | `positionMs`                                          | `PlaybackStatus`; was in seconds                                                                     |
| `artwork`                      | `artworkUri`                                          | `Track`                                                                                              |
| `"not-loaded"`                 | `"not-found"`                                         | Error code                                                                                           |
| `"no-such-track"`              | `"not-found"`, or `"invalid-input"` for an empty list | Error code                                                                                           |
| `"cannot-load"`                | `"unreadable"` or `"network"`                         | Error code                                                                                           |

- `seekTo` takes milliseconds, `seek` took seconds.
- `durationMs` is `null` while the length is not known, no longer `0`.

### [BackgroundLocation](/modules/background-location)

| Before                     | Now                               | Where                             |
| -------------------------- | --------------------------------- | --------------------------------- |
| `BackgroundLocationAccess` | `BackgroundLocationPermission`    |                                   |
| `tracking()`               | `isTracking()`                    |                                   |
| `notificationTitle`        | `notificationAndroid`             | `TrackingOptions`                 |
| `time`                     | `at`                              | `TrackedPosition`, `AreaCrossing` |
| `"not-visible"`            | `"busy"`                          | Error code                        |
| `"invalid-area"`           | `"invalid-input"` or `"too-many"` | Error code                        |

- `notificationTitle` and `notificationText` are one object: `notificationAndroid: { title, text }`.
- The error code `"failed"` is gone, since nothing used it.

### [BackgroundTasks](/modules/background-tasks)

| Before                 | Now                         | Where      |
| ---------------------- | --------------------------- | ---------- |
| `BackgroundPermission` | `BackgroundTasksPermission` |            |
| `"not-scheduled"`      | `"not-found"`               | Error code |

### [BarcodeScanner](/modules/barcode-scanner)

| Before               | Now                | Where                     |
| -------------------- | ------------------ | ------------------------- |
| `available()`        | `isAvailable()`    |                           |
| `CameraAccess`       | `CameraPermission` |                           |
| `camera`             | `side`             | `BarcodeScannerViewProps` |
| `"in-use"`           | `"busy"`           | `CameraFailureReason`     |
| `"other"`            | `"failed"`         | `CameraFailureReason`     |
| `"image-unreadable"` | `"unreadable"`     | Error code                |

### [Bluetooth](/modules/bluetooth)

| Before             | Now                   | Where                            |
| ------------------ | --------------------- | -------------------------------- |
| `BluetoothAccess`  | `BluetoothPermission` |                                  |
| `bytes`            | `data`                | `ValueChange`                    |
| `timeout`          | `timeoutMs`           | `ConnectOptions`; was in seconds |
| `"unsupported"`    | `"unavailable"`       | Error code                       |
| `"no-such-device"` | `"not-found"`         | Error code                       |
| `"no-such-value"`  | `"not-found"`         | Error code                       |

- `chooseWeb` returns `null` when the user closes the list, and no longer fails with `cancelled`.

### [Calendar](/modules/calendar)

| Before               | Now                  | Where                           |
| -------------------- | -------------------- | ------------------------------- |
| `CalendarAccess`     | `CalendarPermission` |                                 |
| `url`                | `urlIOS`             | `EventDetails`, `CalendarEvent` |
| `reminders`          | `reminderMinutes`    | `EventDetails`, `CalendarEvent` |
| `"invalid-event"`    | `"invalid-input"`    | Error code                      |
| `"invalid-calendar"` | `"invalid-input"`    | Error code                      |

### [Calls](/modules/calls)

| Before           | Now                | Where      |
| ---------------- | ------------------ | ---------- |
| `"no-such-call"` | `"not-found"`      | Error code |
| `"not-allowed"`  | `"not-configured"` | Error code |

### [Camera](/modules/camera)

| Before         | Now                | Where                           |
| -------------- | ------------------ | ------------------------------- |
| `CameraAccess` | `CameraPermission` |                                 |
| `fit`          | `contentFit`       | `CameraViewProps`               |
| `maxSeconds`   | `maxDurationMs`    | `RecordOptions`; was in seconds |
| `seconds`      | `durationMs`       | `Recording`; was in seconds     |
| `"in-use"`     | `"busy"`           | `CameraFailureReason`           |
| `"other"`      | `"failed"`         | `CameraFailureReason`           |

### [Clipboard](/modules/clipboard)

| Before               | Now                   | Where         |
| -------------------- | --------------------- | ------------- |
| `expiresAfterMs`     | `expiresAfterMsIOS`   | `CopyOptions` |
| `"not-allowed"`      | `"permission-denied"` | Error code    |
| `"image-unreadable"` | `"unreadable"`        | Error code    |

### [Composer](/modules/composer)

| Before                 | Now                                 | Where      |
| ---------------------- | ----------------------------------- | ---------- |
| `"invalid-attachment"` | `"invalid-input"` or `"unreadable"` | Error code |

### [Contacts](/modules/contacts)

| Before              | Now                  | Where      |
| ------------------- | -------------------- | ---------- |
| `ContactAccess`     | `ContactsPermission` |            |
| `picture()`         | `image()`            |            |
| `hasPicture`        | `hasImage`           | `Contact`  |
| `"invalid-contact"` | `"invalid-input"`    | Error code |

### [Controls](/modules/controls)

| Before    | Now          | Where         |
| --------- | ------------ | ------------- |
| `display` | `displayIOS` | `PickerProps` |
| `iconIOS` | `symbolIOS`  | `MenuItem`    |

### [Crypto](/modules/crypto)

| Before                 | Now               | Where      |
| ---------------------- | ----------------- | ---------- |
| `"length-too-large"`   | `"too-large"`     | Error code |
| `"invalid-key"`        | `"invalid-input"` | Error code |
| `"random-unavailable"` | `"failed"`        | Error code |

### [DatePicker](/modules/date-picker)

| Before            | Now                 | Where                                |
| ----------------- | ------------------- | ------------------------------------ |
| `minuteInterval`  | `minuteIntervalIOS` | `PickOptions`, `DatePickerViewProps` |
| `appearance`      | `dark`              | `PickOptions`, `DatePickerViewProps` |
| `display`         | `displayIOS`        | `DatePickerViewProps`                |
| `"not-allowed"`   | `"unavailable"`     | Error code                           |
| `"invalid-value"` | `"invalid-input"`   | Error code                           |

- `dark: true` or `false` instead of `appearance: "dark"` or `"light"`; `PickerAppearance` is gone.

### [Device](/modules/device)

| Before                      | Now                                                    | Where      |
| --------------------------- | ------------------------------------------------------ | ---------- |
| `"biometrics-unavailable"`  | `"unavailable"`                                        | Error code |
| `"biometrics-not-enrolled"` | `"not-enrolled"`                                       | Error code |
| `"authentication-failed"`   | `"failed"`, or `"invalid-input"` for an empty `reason` | Error code |

### [Diagnostics](/modules/diagnostics)

| Before | Now  | Where              |
| ------ | ---- | ------------------ |
| `atMs` | `at` | `DiagnosticReport` |

### [DocumentPicker](/modules/document-picker)

- `save` fails with `unreadable` for a file that is missing, no longer `invalid-input`.

### [DocumentScanner](/modules/document-scanner)

| Before        | Now             | Where |
| ------------- | --------------- | ----- |
| `available()` | `isAvailable()` |       |

### [FileSystem](/modules/file-system)

| Before          | Now               | Where      |
| --------------- | ----------------- | ---------- |
| `"invalid-uri"` | `"invalid-input"` | Error code |

- `modifiedAt` is `null` when the system does not tell it, no longer `0`.

### [FirebaseAnalytics](/modules/firebase-analytics)

- `setSessionTimeout` takes milliseconds, no longer seconds.

### [FirebaseCrashlytics](/modules/firebase-crashlytics)

| Before                  | Now                     | Where |
| ----------------------- | ----------------------- | ----- |
| `collectionEnabled()`   | `isCollectionEnabled()` |       |
| `crashedLastRun()`      | `didCrashLastRun()`     |       |
| `deleteUnsentReports()` | `removeUnsentReports()` |       |

- `setUserId(null)` clears the user, no longer an empty text.

### [FirebaseMessaging](/modules/firebase-messaging)

| Before      | Now          | Where |
| ----------- | ------------ | ----- |
| `onMessage` | `onReceived` |       |

- A topic with a wrong name fails with `invalid-input`, no longer `failed`.
- A call without a network fails with `network`. It was `failed`, or `unavailable` in `register`.
- An iOS app without the push capability fails with `not-configured`, no longer `unavailable`.

### [FirebaseRemoteConfig](/modules/firebase-remote-config)

| Before        | Now              | Where                       |
| ------------- | ---------------- | --------------------------- |
| `"throttled"` | `"rate-limited"` | Error code                  |
| `retryAtMs`   | `retryAt`        | `FirebaseRemoteConfigError` |

### [GoogleMobileAds](/modules/google-mobile-ads)

| Before         | Now                        | Where                  |
| -------------- | -------------------------- | ---------------------- |
| `AdsError`     | `GoogleMobileAdsError`     |                        |
| `AdsErrorCode` | `GoogleMobileAdsErrorCode` |                        |
| `loaded()`     | `isLoaded()`               |                        |
| `onImpression` | `onImpressionRecorded`     | `BannerAd`, `NativeAd` |

- `mediaAspectRatio` is `null` for an ad without a picture or video, no longer `0`.

### [GoogleSignIn](/modules/google-sign-in)

| Before         | Now               | Where        |
| -------------- | ----------------- | ------------ |
| `revoke()`     | `unlink()`        |              |
| `photoUrl`     | `profileImageUrl` | `GoogleUser` |
| `"signed-out"` | `"not-signed-in"` | Error code   |

### [Health](/modules/health)

| Before          | Now             | Where      |
| --------------- | --------------- | ---------- |
| `"unsupported"` | `"unavailable"` | Error code |

### [Image](/modules/image)

| Before     | Now         | Where           |
| ---------- | ----------- | --------------- |
| `autoplay` | `autoplays` | `ImageProps`    |
| `loaded`   | `bytes`     | `ImageProgress` |

- `total` in `onProgressed` is `null` when the server sends no length, no longer `0`.

### [ImageManipulator](/modules/image-manipulator)

| Before                 | Now               | Where      |
| ---------------------- | ----------------- | ---------- |
| `"invalid-step"`       | `"invalid-input"` | Error code |
| `"unsupported-format"` | `"unavailable"`   | Error code |

### [ImagePicker](/modules/image-picker)

| Before       | Now             | Where                            |
| ------------ | --------------- | -------------------------------- |
| `front`      | `side`          | `CaptureOptions`                 |
| `maxSeconds` | `maxDurationMs` | `CaptureOptions`; was in seconds |

- `pick("images", 5)` is `pick({ limit: 5 })`, and `pick("videos", 1)` is `pick({ media: "videos" })`: one image is the default, and `limit: 0` sets no limit.
- `capture({ front: true })` is `capture({ side: "front" })`.

### [InAppUpdates](/modules/in-app-updates)

| Before          | Now            | Where                 |
| --------------- | -------------- | --------------------- |
| `onProgress`    | `onProgressed` |                       |
| `"canceled"`    | `"cancelled"`  | `UpdateProgressState` |
| `"not-visible"` | `"busy"`       | Error code            |

- `onProgressed` passes an object, `{ state, bytes, total }`, and also runs while the update downloads. It passed only the text that is now `state`.
- `check` returns the state `downloading` for a flexible update that is on its way, no longer `interrupted`.

### [Intents](/modules/intents)

| Before              | Now                   | Where      |
| ------------------- | --------------------- | ---------- |
| `"no-app"`          | `"unavailable"`       | Error code |
| `"not-allowed"`     | `"permission-denied"` | Error code |
| `"file-unreadable"` | `"unreadable"`        | Error code |

- A `className` without its `packageName`, and a list in `extras` that mixes kinds, fail with `invalid-input`, no longer `internal`.

### [KeepAwake](/modules/keep-awake)

- On the web, a page the user does not see fails with `busy`, no longer `unavailable`.

### [Kv](/modules/kv)

| Before        | Now            | Where      |
| ------------- | -------------- | ---------- |
| `"io"`        | `"failed"`     | Error code |
| `"corrupted"` | `"unreadable"` | Error code |

- `freedBytes` of `compact` is a number, no longer a `bigint`.

### [LiveActivities](/modules/live-activities)

| Before               | Now                           | Where                        |
| -------------------- | ----------------------------- | ---------------------------- |
| `onPushTokenIOS`     | `onPushTokenChangedIOS`       |                              |
| `symbol`             | `symbolIOS`                   | `LiveActivityContent`        |
| `startedAtMs`        | `startedAt`                   | `LiveActivityContent`        |
| `endsAtMs`           | `endsAt`                      | `LiveActivityContent`        |
| `push`               | `pushIOS`                     | `StartOptions`               |
| `keepSeconds`        | `keepMs`                      | `EndOptions`; was in seconds |
| `"unsupported"`      | `"unavailable"`               | Error code                   |
| `"not-permitted"`    | `"permission-denied"`         | Error code                   |
| `"not-in-front"`     | `"busy"`                      | Error code                   |
| `"too-much"`         | `"too-many"` or `"too-large"` | Error code                   |
| `"not-running"`      | `"not-found"`                 | Error code                   |
| `"image-unreadable"` | `"unreadable"`                | Error code                   |
| `"invalid-content"`  | `"invalid-input"`             | Error code                   |

- A server that sends updates by push uses the new names of the content too: `symbolIOS`, `startedAt`, and `endsAt`. Apps on both versions may be out at once, so send the old names beside them until nobody uses the old version.
- An activity that runs while the user updates the app keeps its symbol and its timer.

### [LivePhotos](/modules/live-photos)

| Before | Now          | Where                |
| ------ | ------------ | -------------------- |
| `fit`  | `contentFit` | `LivePhotoViewProps` |

### [LocalDiscovery](/modules/local-discovery)

| Before           | Now                   | Where      |
| ---------------- | --------------------- | ---------- |
| `"invalid-type"` | `"invalid-input"`     | Error code |
| `"not-allowed"`  | `"permission-denied"` | Error code |

### [Location](/modules/location)

| Before              | Now                  | Where      |
| ------------------- | -------------------- | ---------- |
| `LocationAccess`    | `LocationPermission` |            |
| `precise()`         | `isPrecise()`        |            |
| `servicesEnabled()` | `isTurnedOn()`       |            |
| `time`              | `at`                 | `Position` |

- A device with location turned off fails with `unavailable`, no longer `failed`.

### [Maps](/modules/maps)

| Before            | Now               | Where      |
| ----------------- | ----------------- | ---------- |
| `"invalid-place"` | `"invalid-input"` | Error code |

- `moveTo` and `showPoints` take their duration in milliseconds, no longer seconds.
- A call while the app is not on screen fails with `busy` on Android, no longer `unavailable`.

### [MediaLibrary](/modules/media-library)

| Before        | Now                      | Where                                   |
| ------------- | ------------------------ | --------------------------------------- |
| `PhotoAccess` | `MediaLibraryPermission` |                                         |
| `created`     | `createdAt`              | `Photo`, `LibraryVideo`; was in seconds |

- `photos(0, 30)` is `photos({ limit: 30 })`, and `photos(30, 30)` is `photos({ offset: 30, limit: 30 })`; the same for `videos`.
- `createdAt` is in milliseconds, `created` was in seconds. It is `null` when Android does not know the time.
- `permission()` is new; it returns `not-asked` before the user answered.

### [NaverLogin](/modules/naver-login)

| Before      | Now                    | Where          |
| ----------- | ---------------------- | -------------- |
| `expiresAt` | `accessTokenExpiresAt` | `NaverToken`   |
| `mobile`    | `phoneNumber`          | `NaverProfile` |

### [Network](/modules/network)

| Before                  | Now                       | Where             |
| ----------------------- | ------------------------- | ----------------- |
| `airplaneModeAndroid()` | `isAirplaneModeAndroid()` |                   |
| `carrier`               | `carrierAndroid`          | `CellularNetwork` |
| `country`               | `countryAndroid`          | `CellularNetwork` |
| `operatorCode`          | `operatorCodeAndroid`     | `CellularNetwork` |

### [Nfc](/modules/nfc)

| Before          | Now              | Where                                        |
| --------------- | ---------------- | -------------------------------------------- |
| `message`       | `messageIOS`     | `NfcOptions`, `WriteOptions`, `CloseOptions` |
| `doneMessage`   | `doneMessageIOS` | `NfcOptions`, `WriteOptions`                 |
| `failed`        | `failedIOS`      | `CloseOptions`                               |
| `"unsupported"` | `"unavailable"`  | Error code                                   |
| `"too-long"`    | `"too-large"`    | Error code                                   |

- `read`, `write`, and `open` return `null` when the user closes the sheet or `close` ends the wait, and no longer fail with `cancelled`.
- `capacity` is `null` in a browser, which does not tell it, and for a tag that holds no records. It was `0`.

### [Notifications](/modules/notifications)

| Before                   | Now                      | Where                 |
| ------------------------ | ------------------------ | --------------------- |
| `deleteChannelAndroid()` | `removeChannelAndroid()` |                       |
| `provisional`            | `provisionalIOS`         | `PermissionOptions`   |
| `channelId`              | `channelIdAndroid`       | `NotificationContent` |
| `"not-permitted"`        | `"permission-denied"`    | Error code            |
| `"image-unreadable"`     | `"unreadable"`           | Error code            |
| `"push-unavailable"`     | `"unavailable"`          | Error code            |

- `setForegroundPresentation` takes only what should be off; a part you leave out is on.
- `pushTokenIOS` fails with `not-configured` without the push entitlement and with `timed-out` when Apple does not answer. Both were `push-unavailable`.

### [OnDeviceAi](/modules/on-device-ai)

| Before               | Now                    | Where                |
| -------------------- | ---------------------- | -------------------- |
| `onDownloadProgress` | `onDownloadProgressed` |                      |
| `fraction`           | `progress`             | `AiDownloadProgress` |
| `onText`             | `onTextChanged`        |                      |
| `"unsupported"`      | `"unavailable"`        | `AiAvailability`     |
| `"in-background"`    | `"busy"`               | Error code           |
| `"too-long"`         | `"too-large"`          | Error code           |

### [Passkeys](/modules/passkeys)

| Before              | Now               | Where      |
| ------------------- | ----------------- | ---------- |
| `supported()`       | `isAvailable()`   |            |
| `"invalid-options"` | `"invalid-input"` | Error code |

### [Payments](/modules/payments)

| Before       | Now                | Where            |
| ------------ | ------------------ | ---------------- |
| `needsPhone` | `needsPhoneNumber` | `PaymentRequest` |
| `phone`      | `phoneNumber`      | `Payment`        |

### [Pdf](/modules/pdf)

| Before           | Now               | Where      |
| ---------------- | ----------------- | ---------- |
| `PdfPicture`     | `PdfImage`        |            |
| `"no-such-page"` | `"invalid-input"` | Error code |

- A server that cannot be reached fails with `network`, no longer `not-found`.

### [Print](/modules/print)

| Before           | Now               | Where      |
| ---------------- | ----------------- | ---------- |
| `"invalid-size"` | `"invalid-input"` | Error code |

### [QuickActions](/modules/quick-actions)

| Before              | Now                             | Where         |
| ------------------- | ------------------------------- | ------------- |
| `iconIOS`           | `symbolIOS`                     | `QuickAction` |
| `iconAndroid`       | `imageUriAndroid`               | `QuickAction` |
| `"icon-unreadable"` | `"unreadable"`                  | Error code    |
| `"refused"`         | `"invalid-input"` or `"failed"` | Error code    |

### [ScreenCapture](/modules/screen-capture)

| Before        | Now             | Where |
| ------------- | --------------- | ----- |
| `recording()` | `isRecording()` |       |

- `capture` fails with `busy` when the app shows no window, no longer `not-found`.

### [ScreenOrientation](/modules/screen-orientation)

| Before          | Now             | Where      |
| --------------- | --------------- | ---------- |
| `"unsupported"` | `"unavailable"` | Error code |

### [Sensors](/modules/sensors)

| Before         | Now                | Where       |
| -------------- | ------------------ | ----------- |
| `SensorAccess` | `SensorPermission` |             |
| `available()`  | `isAvailable()`    |             |
| `isNear`       | `near`             | `Proximity` |

### [Sharing](/modules/sharing)

| Before              | Now                                 | Where      |
| ------------------- | ----------------------------------- | ---------- |
| `"invalid-content"` | `"invalid-input"` or `"unreadable"` | Error code |

- On the web, a call that does not follow a tap fails with `unavailable`, no longer `failed`.

### [Sockets](/modules/sockets)

| Before          | Now                   | Where      |
| --------------- | --------------------- | ---------- |
| `"unreachable"` | `"network"`           | Error code |
| `"not-trusted"` | `"untrusted"`         | Error code |
| `"not-allowed"` | `"permission-denied"` | Error code |

### [Speech](/modules/speech)

| Before              | Now                                                                | Where      |
| ------------------- | ------------------------------------------------------------------ | ---------- |
| `speaking()`        | `isSpeaking()`                                                     |            |
| `"voice-not-found"` | `"not-found"` for `voice`, `"unsupported-language"` for `language` | Error code |

### [SpeechRecognition](/modules/speech-recognition)

| Before                 | Now                           | Where                                |
| ---------------------- | ----------------------------- | ------------------------------------ |
| `SpeechAccess`         | `SpeechRecognitionPermission` |                                      |
| `available()`          | `isAvailable()`               |                                      |
| `locales()`            | `languages()`                 |                                      |
| `locale`               | `language`                    | `ListenOptions`, `TranscribeOptions` |
| `start`                | `startMs`                     | `TimedText`; was in seconds          |
| `end`                  | `endMs`                       | `TimedText`; was in seconds          |
| `"locale-unsupported"` | `"unsupported-language"`      | Error code                           |
| `"offline"`            | `"network"`                   | Error code                           |
| `"file-unreadable"`    | `"unreadable"`                | Error code                           |

### [Spotlight](/modules/spotlight)

| Before        | Now          | Where        |
| ------------- | ------------ | ------------ |
| `removeAll()` | `clear()`    |              |
| `pictureUri`  | `imageUri`   | `SearchItem` |
| `expiresAtMs` | `expiresAt`  | `SearchItem` |
| `"full"`      | `"too-many"` | Error code   |

- A picture that cannot be read fails with `unreadable`, no longer `invalid-input`.

### [Sqlite](/modules/sqlite)

| Before                | Now                                 | Where      |
| --------------------- | ----------------------------------- | ---------- |
| `"invalid-name"`      | `"invalid-input"`                   | Error code |
| `"invalid-parameter"` | `"invalid-input"`                   | Error code |
| `"invalid-file"`      | `"unreadable"` or `"invalid-input"` | Error code |

### [StoreReview](/modules/store-review)

| Before       | Now             | Where              |
| ------------ | --------------- | ------------------ |
| `appStoreId` | `appStoreIdIOS` | `StorePageOptions` |

- On iOS, an App Store ID that is missing or not a number fails with `invalid-input`, no longer `unavailable`.

### [SystemUi](/modules/system-ui)

| Before            | Now               | Where      |
| ----------------- | ----------------- | ---------- |
| `"invalid-color"` | `"invalid-input"` | Error code |

### [TextRecognition](/modules/text-recognition)

| Before               | Now                      | Where      |
| -------------------- | ------------------------ | ---------- |
| `"image-unreadable"` | `"unreadable"`           | Error code |
| `"unknown-language"` | `"unsupported-language"` | Error code |

- On Android, a reader that cannot be downloaded without a network fails with `network`, no longer `unavailable`.

### [TrackingTransparency](/modules/tracking-transparency)

| Before           | Now                   | Where |
| ---------------- | --------------------- | ----- |
| `status()`       | `permission()`        |       |
| `request()`      | `requestPermission()` |       |
| `TrackingStatus` | `TrackingPermission`  |       |

### [Transfer](/modules/transfer)

| Before              | Now            | Where      |
| ------------------- | -------------- | ---------- |
| `"file-unreadable"` | `"unreadable"` | Error code |
| `"file-unwritable"` | `"unwritable"` | Error code |

### [Translator](/modules/translator)

| Before                    | Now                      | Where                    |
| ------------------------- | ------------------------ | ------------------------ |
| `"unsupported"`           | `"unavailable"`          | `TranslatorAvailability` |
| `"unsupported-languages"` | `"unsupported-language"` | Error code               |

- On iOS before 26, a missing language while the app is not on screen fails with `busy`, no longer `not-downloaded`.

### [Updates](/modules/updates)

| Before          | Now            | Where            |
| --------------- | -------------- | ---------------- |
| `onProgress`    | `onProgressed` |                  |
| `createdMs`     | `createdAt`    | `Update`         |
| `sizeBytes`     | `size`         | `Update`         |
| `isBuiltIn`     | `builtIn`      | `Update`         |
| `isDownloaded`  | `downloaded`   | `Update`         |
| `receivedBytes` | `bytes`        | `UpdateProgress` |
| `totalBytes`    | `total`        | `UpdateProgress` |

- `setChannel` fails with `invalid-input` for a wrong name, no longer `not-configured`, which has no `message` any more.

### [Video](/modules/video)

| Before        | Now               | Where                                            |
| ------------- | ----------------- | ------------------------------------------------ |
| `seek()`      | `seekTo()`        | `Video`                                          |
| `repeat`      | `repeats`         | `VideoProps`                                     |
| `startAt`     | `startPositionMs` | `VideoProps`; was in seconds                     |
| `skipSeconds` | `skipMs`          | `VideoDetails`; was in seconds                   |
| `artwork`     | `artworkUri`      | `VideoDetails`                                   |
| `duration`    | `durationMs`      | `VideoLoad`, `VideoProgress`; was in seconds     |
| `position`    | `positionMs`      | `VideoProgress`, `VideoPosition`; was in seconds |
| `buffered`    | `bufferedMs`      | `VideoProgress`; was in seconds                  |

- `seekTo` takes milliseconds, `seek` took seconds.
- `durationMs` is `null` for a live stream, no longer `0`.

### [VideoCompressor](/modules/video-compressor)

| Before       | Now            | Where              |
| ------------ | -------------- | ------------------ |
| `onProgress` | `onProgressed` |                    |
| `fraction`   | `progress`     | `CompressProgress` |

### [VideoThumbnails](/modules/video-thumbnails)

| Before   | Now          | Where              |
| -------- | ------------ | ------------------ |
| `timeMs` | `positionMs` | `ThumbnailOptions` |

### [VisualEffects](/modules/visual-effects)

| Before             | Now                  | Where                   |
| ------------------ | -------------------- | ----------------------- |
| `glassAvailable()` | `isGlassAvailable()` |                         |
| `blurAvailable()`  | `isBlurAvailable()`  |                         |
| `transition`       | `transitionMs`       | `MeshGradientViewProps` |

### [WalletPasses](/modules/wallet-passes)

| Before           | Now                                               | Where      |
| ---------------- | ------------------------------------------------- | ---------- |
| `"invalid-pass"` | `"invalid-input"`, `"unreadable"`, or `"network"` | Error code |

### [WebBrowser](/modules/web-browser)

| Before             | Now                | Where            |
| ------------------ | ------------------ | ---------------- |
| `controlsColor`    | `controlsColorIOS` | `BrowserOptions` |
| `readerMode`       | `readerModeIOS`    | `BrowserOptions` |
| `showTitle`        | `showTitleAndroid` | `BrowserOptions` |
| `presentation`     | `presentationIOS`  | `BrowserOptions` |
| `"invalid-url"`    | `"invalid-input"`  | Error code       |
| `"invalid-option"` | `"invalid-input"`  | Error code       |

### [WebViews](/modules/web-views)

| Before             | Now                 | Where              |
| ------------------ | ------------------- | ------------------ |
| `onMessage`        | `onMessageReceived` | `WebView`          |
| `onDownload`       | `onDownloadStarted` | `WebView`          |
| `isLoading`        | `loading`           | `WebPage`          |
| `bytes`            | `size`              | `WebDownload`      |
| `"offline"`        | `"network"`         | `WebFailureReason` |
| `"timeout"`        | `"timed-out"`       | `WebFailureReason` |
| `"other"`          | `"failed"`          | `WebFailureReason` |
| `"invalid-url"`    | `"invalid-input"`   | Error code         |
| `"invalid-cookie"` | `"invalid-input"`   | Error code         |

- `network` also covers a server that has no such name or does not answer, which was `not-found`.

### [Widgets](/modules/widgets)

| Before               | Now               | Where        |
| -------------------- | ----------------- | ------------ |
| `fromMs`             | `from`            | `WidgetFace` |
| `symbol`             | `symbolIOS`       | `WidgetItem` |
| `untilMs`            | `until`           | `WidgetItem` |
| `sinceMs`            | `since`           | `WidgetItem` |
| `"unsupported"`      | `"unavailable"`   | Error code   |
| `"unknown-widget"`   | `"not-found"`     | Error code   |
| `"invalid-content"`  | `"invalid-input"` | Error code   |
| `"image-unreadable"` | `"unreadable"`    | Error code   |

### [Wifi](/modules/wifi)

| Before          | Now             | Where             |
| --------------- | --------------- | ----------------- |
| `isHidden`      | `hidden`        | `WifiCredentials` |
| `"unsupported"` | `"unavailable"` | Error code        |

### [Zip](/modules/zip)

| Before          | Now               | Where           |
| --------------- | ----------------- | --------------- |
| `onProgress`    | `onProgressed`    |                 |
| `isEncrypted`   | `encrypted`       | `ZipEntry`      |
| `maxSize`       | `maxBytes`        | `UnpackOptions` |
| `"invalid-uri"` | `"invalid-input"` | Error code      |
| `"invalid-zip"` | `"unreadable"`    | Error code      |
