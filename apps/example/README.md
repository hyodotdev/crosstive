# Crosstive example app

Small sample apps built on every official module, and the checks that keep
the modules working. The menu opens each sample inside the app:

| Sample              | Modules                                                                | What to try                                                                                 |
| ------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Voice Memos         | `audio`, `kv`                                                          | Record, pause, go on, play back, restart the app and play again                             |
| Mixtape             | `audio`, `image`                                                       | Play, lock the phone, control it from the lock screen; skip, repeat, change the speed       |
| Tuner               | `audio`                                                                | Listen, and play a note on another device                                                   |
| Player              | `video`, `video-thumbnails`, `image-picker`                            | Play, seek by the strip of frames, change the speed, full screen                            |
| Pictures            | `image`                                                                | Tap a picture to fade it in; load the grid again; the cache                                 |
| Photo Resizer       | `image-picker`, `image-manipulator`                                    | Pick or crop a photo, then compare the sizes of the copy                                    |
| Read Aloud          | `speech`                                                               | A text in three accents, each word marked as it is spoken                                   |
| Gallery             | `media-library`                                                        | Grid of the photo library, a photo full screen                                              |
| Smaller Video       | `video-compressor`, `image-picker`                                     | Compress a video, stop it, compare the sizes                                                |
| Camera              | `image-picker`, `media-library`, `video`                               | Take a photo and a video, save each to the photo library                                    |
| Blur and glass      | `visual-effects`                                                       | Scroll the photos behind the bar                                                            |
| Sky                 | `visual-effects`                                                       | Watch the colors drift, and change the hour                                                 |
| Notes               | `kv`                                                                   | Notes that survive a restart; compact the store                                             |
| Files               | `file-system`, `document-picker`, `sharing`                            | Write, add, open, share, and delete files                                                   |
| Backup              | `zip`, `file-system`, `sharing`                                        | Pack files into a locked ZIP file and open it again                                         |
| Trail Guide         | `pdf`, `web-browser`                                                   | Read a PDF guide, and jump along its pages                                                  |
| Read Later          | `share-receiver`                                                       | Keep the links and photos other apps share to this one                                      |
| Clipboard           | `clipboard`, `image-picker`                                            | Copy text, bold text, or a photo, and paste each                                            |
| Passwords           | `crypto`                                                               | Passwords from secure random bytes; SHA-2 of typed text                                     |
| Vault               | `secure-store`, `device`                                               | A secret behind a biometric prompt, where there is one                                      |
| Expenses            | `sqlite`                                                               | Add amounts, restart the app; a price of zero is refused                                    |
| Downloads           | `transfer`, `file-system`                                              | Watch the bar, stop a download, reopen the sample                                           |
| Invoice             | `print`, `sharing`, `composer`                                         | Print, share a PDF, attach it to an email                                                   |
| Device              | `device`, `application`                                                | The device, the app, the battery, biometrics                                                |
| Connection          | `network`                                                              | Turn Wi-Fi off and on                                                                       |
| Where Am I          | `location`                                                             | The position, and its address outside a browser                                             |
| Languages           | `localization`                                                         | The preferred languages, with a date and a number in each                                   |
| Desk Clock          | `keep-awake`, `screen-orientation`, `system-ui`                        | Screen on, turned on its side, in a color                                                   |
| Touch               | `haptics`                                                              | Every pattern; needs a device with a vibration motor                                        |
| Ticket              | `brightness`, `screen-capture`, `keep-awake`                           | Full brightness, and no copy in a screenshot                                                |
| Scanner             | `barcode-scanner`, `image-picker`, `clipboard`                         | Point it at a code, or read a picture of one                                                |
| Level               | `sensors`                                                              | Lay the device flat; count steps on a phone                                                 |
| Heart Rate          | `bluetooth`                                                            | Find what is near; a heart rate sensor shows its beats                                      |
| Health Diary        | `health`                                                               | The week's steps, last night's sleep, and a button to note a glass of water                 |
| Order Tracker       | `live-activities`                                                      | An order on the Lock Screen and in the Dynamic Island, and a timer that runs by itself      |
| Water Widget        | `widgets`                                                              | Glasses of water, counted in the app and in a widget on the Home Screen and the Lock Screen |
| Live Update         | `updates`                                                              | Which JavaScript runs, and a newer one without the store                                    |
| App Checkup         | `diagnostics`                                                          | How fast the app started, its memory, and what ended it before                              |
| Clock Check         | `sockets`                                                              | A time server's answer over UDP                                                             |
| On This Wi-Fi       | `local-discovery`                                                      | Printers, AirPlay speakers, and Chromecasts, found by name                                  |
| Call from a Friend  | `calls`, `crypto`                                                      | The phone rings for the app, also when it is locked                                         |
| Live Photo          | `live-photos`, `image-picker`                                          | A photo that moves while you press it                                                       |
| Tea Shop            | `payments`                                                             | One tea, paid with Apple Pay or Google Pay and a test card                                  |
| Tag Writer          | `nfc`                                                                  | Put a link on a tag, then hold it to any phone                                              |
| Date and Time       | `date-picker`                                                          | A day in the screen, a time in a dialog                                                     |
| Web Page            | `web-browser`                                                          | A page over the app; a stand-in sign-in that returns                                        |
| Reminders           | `notifications`, `date-picker`, `kv`                                   | Schedule one in a minute, close the app, wait                                               |
| Wake Up             | `alarms`, `date-picker`                                                | An alarm for the morning and a timer for tea                                                |
| Drink Orders        | `app-intents`                                                          | A counter that Siri and Shortcuts can order from                                            |
| Recipe Box          | `spotlight`                                                            | Recipes that the search of the iPhone finds                                                 |
| Guest Wi-Fi         | `wifi`, `location`                                                     | A network to save on the phone, and the name of the current one                             |
| Folding Book        | `foldable`                                                             | Two pages that meet at the fold of the phone                                                |
| Wallet Pass         | `wallet-passes`, `document-picker`                                     | A ticket for Apple Wallet or Google Wallet                                                  |
| Invite a Friend     | `contacts`, `composer`                                                 | Choose a contact without a permission, write to them                                        |
| Agenda              | `calendar`                                                             | Save an event in the system's form, then list the week                                      |
| Sign In             | `apple-authentication`, `google-sign-in`, `kakao-login`, `naver-login` | Each provider's own button; placeholder keys, so each says why                              |
| Tracking Permission | `tracking-transparency`                                                | The question Apple shows before an app may track you                                        |
| Firebase            | `firebase-messaging`, `firebase-analytics`, `firebase-crashlytics`     | No keys: each action says so                                                                |
| Ads                 | `google-mobile-ads`                                                    | Google's test ads in every shape                                                            |
| Rate This App       | `store-review`                                                         | Finish the list, and the store is asked                                                     |
| App Update          | `in-app-updates`, `application`                                        | Google Play's answer                                                                        |

`system-ui` colors what the system draws behind the app, in `App.tsx`. The app
follows the system's light or dark setting. A sample whose modules do not work
on the platform says where to open it.

A link opens one sample: `crosstive-example://?sample=notes` on a device, and
`/?sample=notes` on the web. The
[playground](https://crosstive.hyo.dev/playground) on the documentation site
is this app's web build beside each sample's source.

**Module checks**, the last entry, runs every member of the generator's two
fixtures, `Echo` (Rust) and `Host` (Swift, Kotlin, and TypeScript), the
conformance suite of each official module, and the timings. A sample is the
first place to look after changing a module: if a sample breaks, the change
broke a real app.

`ios/`, `android/`, `tvos/`, and `web/` are the output of `crosstive build`:
nothing in them is written by hand. The app depends on react-native-tvos, which
builds for iOS, Android, and Apple TV, so the app also has `tvos/`. `crosstive.json` holds the app's name, identifiers,
and the text of the permission prompts the modules require.

A sample is plain usage to copy. When one needs refs, retries, or timers to
work, the module gets the missing piece instead. Add a sample for a new module
in `src/samples/`: its screen, its entry in `samples.json`, and its screen's
name in `index.ts`. `bun run audit:parity` fails for an implemented module
without one.

## Run The Checks

From the repository root, once:

```bash
bun run generate
bun run build:rust --platform ios --platform tvos --platform android --platform web --android-abi arm64-v8a
cd apps/example && bun install
```

Then, with a booted simulator or a connected Android device or emulator:

```bash
bun run check:ios <simulator-udid>
bun run check:tvos <apple-tv-simulator-udid>
bun run check:android <adb-serial>
bun run check:web
```

Each script builds the release app, installs and starts it, reads the app's
log, and prints one line per check and one `BENCH` line per timing. It exits
non-zero when a check fails or the app does not finish within three minutes.
`check:android` needs `ANDROID_HOME`. `check:ios` and `check:tvos` accept
`EXAMPLE_BUILD_DIR` to move Xcode's build output; `check:tvos` needs the tvOS
simulator runtime (`xcodebuild -downloadPlatform tvOS`) and arranges little,
because Apple TV has none of the hardware most arranged cases need. `check:web` bundles the app into `web/`, serves
it, runs the checks in headless Chromium through Playwright, and then checks
that a value Kv stored survives a reload, that a second tab works, and that a
photo can be picked, cropped, and resized. With `CROSSTIVE_REPORT_DIR` set, each script
also writes the [conformance report](../../packages/conformance/README.md#reports)
there.

| Line      | Meaning                                                               |
| --------- | --------------------------------------------------------------------- |
| `PASS`    | The check ran and matched                                             |
| `FAIL`    | The check ran and did not match                                       |
| `RUN`     | A conformance case starts; a script may act on it                     |
| `BLOCKED` | A conformance case this device run could not arrange; it did not pass |

Some conformance cases need the device in a certain state. The scripts arrange
what they can and tell the app at launch:

| Need                                                           | `check:android`                                              | `check:ios`                                    | `check:web`                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- | -------------------------------------------------- |
| `battery-changes`                                              | Changes the reported level with `dumpsys battery`            | Not possible: the simulator reports no battery | Replaces the Battery Status API with a moving one  |
| `biometric-match`                                              | On an emulator with a fingerprint enrolled                   | Enrolls a face and matches it (the default)    | Not needed: `authenticate` is iOS and Android only |
| `biometric-none-enrolled`                                      | When the device has a sensor and nothing enrolled            | With `BIOMETRICS=none`                         | Not needed                                         |
| `microphone`                                                   | Grants `RECORD_AUDIO`                                        | Grants the microphone; records the Mac's input | A fake microphone that plays a tone                |
| `photos`                                                       | Grants photo access; needs a photo on the device             | Once you allow full access in Gallery          | Not needed: MediaLibrary is iOS and Android only   |
| `recording-interruption`                                       | On an emulator: calls it and answers                         | Not possible: the simulator receives no call   | Revokes the microphone permission                  |
| `rotation`                                                     | On an emulator: turns it through its acceleration sensor     | Not possible: the app stays upright on iPhone  | Not arranged                                       |
| `online`                                                       | When the device reaches crosstive.hyo.dev                    | When the Mac reaches crosstive.hyo.dev         | When this machine reaches crosstive.hyo.dev        |
| `speech-engine`                                                | When an engine answers the text-to-speech intent             | Always: the simulator's runtime has voices     | Never: a browser reads only after a tap            |
| `page-without-interaction`                                     | Not needed: a web need                                       | Not needed                                     | Always: nothing taps the page during the checks    |
| `notifications`                                                | Grants posting; before Android 13 no one is asked            | Not possible: only a person can allow it       | Not needed: Notifications is iOS and Android only  |
| `video`                                                        | Before Android 13: a clip made with `ffmpeg`                 | A clip made with `ffmpeg`                      | Not arranged                                       |
| `video-compression`                                            | With `video`                                                 | With `video`                                   | Not needed                                         |
| `contacts`, `calendar`                                         | On an emulator: grants both, and adds a calendar for the run | Grants both, and resets them                   | Not needed: no browser has them                    |
| `photo-saving`                                                 | On an emulator                                               | With `photos`                                  | Not needed                                         |
| `motion-sensors`, `barometer`                                  | When the device lists them                                   | Not possible: a simulator has none             | Not needed                                         |
| `camera-allowed`                                               | Not arranged                                                 | Not possible: a simulator has no camera        | A fake camera                                      |
| `video-camera-missing`, `mail-unavailable`, `text-unavailable` | Not arranged                                                 | Always: a simulator has none of them           | Not needed                                         |
| `screen-wake-lock`                                             | Not needed                                                   | Not needed                                     | When the browser grants one                        |

`check:tvos` arranges `online`, `speech-engine`, and `video` the way
`check:ios` does. The app arranges the rest itself on every run:

| Need                                                       | The app                                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `barcode-pictures`                                         | Writes a picture of a QR code and of a UPC-A code                              |
| `transfer-progress`, `transfer-running`, `transfer-cancel` | Runs and cancels a download beside the case                                    |
| `picture`, `broken-picture`, `text-picture`                | Writes the files                                                               |
| `firebase-missing`                                         | Sets no Firebase keys in `crosstive.json`                                      |
| `admob-app-id`                                             | Sets Google's sample AdMob app IDs                                             |
| `kakao-app-key`, `naver-client-id`                         | Sets a placeholder key and client ID, enough for the calls that sign nobody in |
| `google-client-id-missing`                                 | Never: the app sets a placeholder Google client ID                             |
| `apns-missing`                                             | Carries no push entitlement                                                    |
| `orientation-lock`                                         | Except on an iPad: the app does not set `UIRequiresFullScreen`                 |
| `speech-words`                                             | On iOS and Apple TV, whose voices report every word                            |
| `video-cancel`                                             | Calls `VideoCompressor.cancel()` at the first `progress`                       |
| `clipboard-change`                                         | Copies a text while the case waits                                             |
| `speech-stop`                                              | Stops the speech a second into the case                                        |
| `notification-arrival`                                     | Shows a notification while the case waits                                      |

The app reads the keys, the entitlement, and `UIRequiresFullScreen` from
`crosstive.json`, so a key removed there turns its need into the `-missing`
one. Every other need takes a person or a real account, and its cases are
blocked.

A device is in one enrollment state per run, so the two biometric cases never
pass in the same run. `check:android` reads the state and does not change it.
`check:ios` sets it and restores the simulator's state afterwards, and resets
the microphone access it granted. iOS 26 asks again after a photo grant from
`simctl`, so for `photos` open Gallery once and allow full access by hand.
Neither script adds a photo first: a device with an empty library reports the
`photos` cases as blocked. With `photo-saving`, a run leaves a photo and a
video in the library.

The scripts never let the cases change the contacts, the calendars, or the
photos of a connected device, because it may be somebody's own.

The app must stay in the foreground while it runs: React Native pauses timers
in a backgrounded app, and the run then times out.

## Native Projects

React Native autolinking installs every module and the Crosstive runtimes from
`package.json`. To change a native project, edit `crosstive.json` and render
it again:

```bash
bun run native
```

A change made directly in `ios/` or `android/` is overwritten, and
`bun run native:check` at the repository root fails on it. A native file
that has to be edited by hand is a CLI defect: fix `packages/template` or the
`build` command.

`check:android` builds the ABI of the connected device. A rust-kind module
needs its library for that ABI first:

```bash
bun run build:rust --platform android --android-abi armeabi-v7a
```

## Layout

| Path                                    | Contents                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| `crosstive.json`                        | App name, identifiers, and permission prompt text for a build                        |
| `ios/`, `android/`, `tvos/`, `web/`     | `crosstive build` output                                                             |
| `App.tsx`                               | The menu, a sample, or the checks; a script opens the checks                         |
| `src/samples/`                          | One sample app per file; `samples.json` lists them for the app and the documentation |
| `src/Home.tsx`                          | The menu                                                                             |
| `src/Checks.tsx`                        | Runs every check and prints one line each to the log                                 |
| `src/ui.tsx`                            | The colors, light and dark, and the few components the samples share                 |
| `src/Header.tsx`, `src/Unavailable.tsx` | The bar above a sample, and what stands in for one that does not run here            |
| `src/address.web.ts`                    | Keeps the open sample in the page's address                                          |
| `assets/icons/`                         | Black line icons, tinted by `Icon` in `src/ui.tsx`                                   |
| `src/conformance.ts`                    | Runs the conformance suite of each official module                                   |
| `src/fixtures.ts`                       | The fixture checks: one group per fixture module                                     |
| `src/bench.ts`                          | The timings                                                                          |
| `src/brokenSound.ts`                    | URI of `assets/broken-sound.m4a`, which the Audio suite plays                        |
| `src/launch.ts`                         | Reads what the link or the script that opened the app asked for                      |
| `src/harness.ts`                        | `describe`, `equal`, `throws`, `rejects` for the fixture checks                      |
| `scripts/`                              | `run-ios.sh`, `run-android.sh`, `run-tvos.sh`, `run-web.sh`                          |
