# 0018: An app-owned `native/` folder beside the generated projects

## Status

Accepted on 2026-12-17. Hyo read this design and asked to move Petgu to
Crosstive completely, which needs it. It adds public contracts
(`crosstive.json` keys, a folder `prebuild` reads, and two hook classes) and
amends rule 5 of [ADR 0012](0012-prebuild-owns-native-directories.md).

## Context

Petgu, a full app moved from Expo to Crosstive, kept `ios/` and
`android/` by hand because [ADR 0014](0014-native-settings-in-crosstive-json.md)'s
keys did not cover it. `prebuild` was run on a copy of it and the result
compared with the hand-kept projects. `prebuild` renders 68 files; of the
files both have, 15 differ, and 25 exist only in the hand-kept projects.

The differences are of four kinds:

1. **Defects of the template.** Every app needs these: the start screen
   leaves before JavaScript draws, Android restores a saved state React Native
   Screens cannot read, Back on the first screen closes the app before Android
   12, libraries build with an NDK the app did not choose, and pods with an
   old deployment target do not build with Xcode 27.
2. **Settings the platform's own tools can merge.** Android manifest entries,
   resources, and ProGuard rules.
3. **Settings no tool merges.** Dynamic frameworks for Firebase 13, Maven
   repositories, Gradle properties, fonts, translated permission texts, a dark
   start screen, and values from the environment.
4. **Code.** Firebase starts in `didFinishLaunching`, two sign-in SDKs take
   their URL before JavaScript does, and an over-the-air update chooses the
   JavaScript bundle. No key can express these.

One JSON key per difference would add about 25 keys, most of them a second
spelling of the Android manifest, and still leave kind 4 unsolved.

## Decision

1. **An app may have a `native/` folder, which it owns.** `prebuild` reads it
   and never writes it. `ios/` and `android/` stay generated and can be
   deleted at any time. Files in `native/` are in the platform's own formats.
   A file there that nothing would use is `CONFIG_INVALID`.
2. **On Android, Gradle merges it.** The generated `app/build.gradle` names
   the parts that exist:

   | Path                                 | Merged by                                            |
   | ------------------------------------ | ---------------------------------------------------- |
   | `native/android/AndroidManifest.xml` | The manifest merger, as an overlay with `tools:`     |
   | `native/android/res/`                | The resource merger; replaces a template resource    |
   | `native/android/proguard-rules.pro`  | `proguardFiles`, after the template's and libraries' |
   | `native/android/kotlin/`             | The Kotlin compiler                                  |

3. **On iOS, `native/ios/*.swift` is compiled into the app.** `prebuild` adds
   each file to the Xcode project's sources. `Info.plist` and entitlements
   keep their `crosstive.json` keys. The Apple TV app compiles the same files.
4. **Native code runs only at named points.** The template defines
   `CrosstiveAppHooks` with empty defaults. An app overrides what it needs in
   a class named `AppHooks`, in `native/ios/AppHooks.swift` and
   `native/android/kotlin/AppHooks.kt`. The file being there is what makes the
   app use it:

   | Point                | Swift                                 | Kotlin                               |
   | -------------------- | ------------------------------------- | ------------------------------------ |
   | The app starts       | `didFinishLaunching(_:options:)`      | `onApplicationCreate(application)`   |
   | A URL opens the app  | `open(_:) -> Bool`, true when handled | None; a library adds its activity    |
   | Choose the JS bundle | `bundleURL() -> URL?`                 | `jsBundleFile(application): String?` |

   A new point is an added method with a default, so apps keep compiling.

5. **New keys, for what no tool merges:**

   | Key                         | Value                                                                                                      |
   | --------------------------- | ---------------------------------------------------------------------------------------------------------- |
   | `fonts`                     | Font files, for iOS, Android, and the web                                                                  |
   | `locales`                   | Language to a JSON file of translated `Info.plist` texts; `CFBundleDisplayName` also names the Android app |
   | `splash.dark`               | `backgroundColor` in dark mode                                                                             |
   | `ios.scheme`                | URL schemes only iOS needs, such as a sign-in SDK's                                                        |
   | `ios.teamId`                | Development team                                                                                           |
   | `ios.useFrameworks`         | `static` or `dynamic`                                                                                      |
   | `ios.staticPods`            | Pods that stay static libraries under `useFrameworks`                                                      |
   | `ios.podfileVariables`      | Ruby globals a podspec reads, as booleans or text                                                          |
   | `android.minify`            | R8 for release builds                                                                                      |
   | `android.mavenRepositories` | URLs, or paths inside the app                                                                              |
   | `android.gradleProperties`  | Lines of `gradle.properties`                                                                               |
   | `android.values`            | Names usable as `${name}` in the manifest and as strings                                                   |
   | `android.signing`           | Names of the environment variables of the release key                                                      |

   `ios.infoPlist` may also replace a template value, such as
   `UIViewControllerBasedStatusBarAppearance`, except one another key sets.

6. **Any text value may contain `${env.NAME}`.** A name that is not set fails
   with `CONFIG_INVALID` before anything is written. `doctor` and `--check`
   read the same environment.
7. **The template fixes the defects of kind 1** for every app. No key.
8. **Files that `pod install` edits are compared by what was rendered.** It
   adds Swift packages and search paths to `project.pbxproj` and reasons to
   `PrivacyInfo.xcprivacy`. `.crosstive-prebuild.json` records a hash of the
   rendered text for these two; `prebuild` rewrites one only when that changes.
   A hand edit to these two files is then not reported.
9. **Still no code at `prebuild` time.** `prebuild` runs no script, plugin, or
   patch. The code in `native/` is compiled into the app like any other.

## Evidence

Petgu was moved to it on 2026-12-17: 13 files in `native/`, and `ios/` and
`android/` no longer in its repository. It was checked on a copy with its own
app ID and made-up keys, built in Release from what `prebuild` rendered, with
no file edited by hand.

- **iOS 26.5 simulator:** Firebase started from `AppHooks.swift`, the app
  opened to its first screen with its fonts, and the launch screen used the
  dark color.
- **Pixel 2 (Android 11):** built with R8 and signed with a throwaway key named
  by `android.signing`. The dark start screen stayed until the first screen was
  drawn, a URL reached the running app, and Back left it running.
- `prebuild --check` found nothing to change after `pod install`, and a fresh
  checkout rendered the same projects.
- Petgu's project had set NDK 28.0. It builds and runs with the template's
  27.1, so there is no key for it.

Not tried: a sign-in round trip, translated permission texts on screen, an
over-the-air update through `bundleURL`, and an iPhone.

## Consequences

- ADR 0012's rule 5 becomes: no hook changes the rendered project, and an
  app's own code and merged files live in `native/`.
- The template's class and file names an overlay can name (`.MainActivity`,
  `AppTheme`) become public contract.
- A library with only an Expo config plugin needs its settings written once
  by the app. Petgu has 14 libraries with one. A page of recipes for common
  libraries replaces reading their plugins.
- A module may still declare only permissions and `Info.plist` keys. Secure
  Store's backup exclusion therefore stays in the app's `res/xml`, and its
  docs must say so.

## Alternatives

- **A key for every setting.** About 25 more keys, a second spelling of the
  manifest, and no answer for code.
- **Run Expo config plugins.** Most libraries have one. It runs third-party
  JavaScript against the project, ties Crosstive to Expo's packages, and
  reverses ADR 0012.
- **Patches applied after `prebuild`.** Covers everything, and breaks whenever
  the template changes the lines around the patch.
- **`prebuild` once, then edit by hand.** What Petgu did before. Every React
  Native upgrade is then a manual diff.
