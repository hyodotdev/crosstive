# App template

The React Native app that `crosstive create` writes and that every
`crosstive build` renders `ios/`, `android/`, and `web/` from: a bare React
Native app on the New Architecture that depends on `crosstive`, with React
Native for Web for the browser. `ios/` builds with SwiftPM unless the app
uses CocoaPods: it sets `ios.packageManager` to `cocoapods` or is on
react-native-tvos. `tvos/` is `native/ios/` with the Apple TV build settings
substituted; a build writes it only for an app on react-native-tvos.

**Owner:** `packages/template`. **Status:** built. `apps/example/ios`,
`apps/example/android`, and `apps/example/web` are rendered from it.

| Directory             | Written by                   | Holds                                                                                                                              |
| --------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `app/`                | `create`, once               | `App.tsx`, the routes in `app/`, `index.js`, `package.json`, Babel, Metro, tsconfig, `AGENTS.md` and `CLAUDE.md` for coding agents |
| `native/ios/`         | every build                  | Xcode project, `Podfile`, `Info.plist`, `AppDelegate.swift`                                                                        |
| `native/ios-swiftpm/` | every build, for SwiftPM     | The files that replace those of `native/ios/`; see [below](#the-swiftpm-project)                                                   |
| `native/android/`     | every build                  | Gradle project, `AndroidManifest.xml`, `MainApplication.kt`                                                                        |
| `native/web/`         | every build                  | `index.html`, the entry that loads every module, Metro web config                                                                  |
| `parts/`              | a build, when a setting asks | Launch screen, start theme, and adaptive icon files and fragments                                                                  |

The template is not a package and is never installed: `build.rs` of
`crates/crosstive-cli` compiles every file here into the CLI binary, so
`create` works offline, and so does a build up to the tools it starts.

## The SwiftPM project

An app that builds with SwiftPM gets `native/ios/` with the files of
`native/ios-swiftpm/` in place of the CocoaPods ones of the same path:

| File                                    | Holds                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------ |
| `__NAME__.xcodeproj/project.pbxproj`    | The project, linking React Native's SwiftPM packages                     |
| `__NAME__.xcodeproj/xcshareddata/`      | The app's scheme                                                         |
| `__NAME__.xcodeproj/.spm-injected.json` | What React Native's `spm` command added to the project                   |
| `ReactNativeSPM/`                       | React Native's build settings and build-phase scripts                    |
| `Podfile`                               | Two comment lines; React Native's CLI finds the iOS project by this file |
| `.gitignore`                            | The SwiftPM build output                                                 |

These are the output of React Native 0.88.1's own `spm` command, with `MyApp`
replaced by `__NAME__` and the build phase below added. When the React
Native version in `app/package.json` changes, regenerate them: render an app,
run `npx react-native spm add` in it, copy the result back here, and add the
phase again.

## The check before a build

Both Xcode projects start with the build phase
`Check that the native project is up to date`, and
`native/android/app/build.gradle` has the task `checkNativeProject`. Each
runs `bin/check-native-project.js` of the `crosstive` package, which stops a
build started outside `crosstive` when the project is out of date
([ADR 0022](../../knowledge/decisions/0022-native-project-checks-itself.md)).

## Tokens

A file path or a file's text may contain `__TOKEN__`. `create` and every build
replace each from `crosstive.json` and the installed modules. A CLI test fails
when a placeholder is left in a rendered app.

| Token                                                                             | Value                                                                                    |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `__NAME__`                                                                        | `name`                                                                                   |
| `__DISPLAY_NAME_XML__`                                                            | `displayName`, escaped for XML and plist                                                 |
| `__DISPLAY_NAME_ANDROID__`                                                        | `displayName`, escaped for an Android string resource                                    |
| `__VERSION__`                                                                     | `version`                                                                                |
| `__IOS_BUNDLE_ID_PBXPROJ__`                                                       | `ios.bundleIdentifier`, quoted the way CocoaPods writes it                               |
| `__IOS_BUILD_NUMBER__`                                                            | `ios.buildNumber`                                                                        |
| `__INFO_PLIST_ENTRIES__`                                                          | `ios.infoPlist`, `scheme`, and `fonts`, as plist entries                                 |
| `__IOS_ORIENTATIONS__`                                                            | `orientation`, as the iPhone orientation list                                            |
| `__IOS_ENTITLEMENTS_SETTING__`                                                    | `CODE_SIGN_ENTITLEMENTS` when `ios.entitlements` is set                                  |
| `__ANDROID_PACKAGE__`                                                             | `android.package`                                                                        |
| `__ANDROID_PACKAGE_KOTLIN__`                                                      | `android.package` with Kotlin's own words quoted, for a `package` line                   |
| `__ANDROID_PACKAGE_PATH__`                                                        | `android.package` as a path, one directory per segment                                   |
| `__ANDROID_VERSION_CODE__`                                                        | `android.versionCode`                                                                    |
| `__ANDROID_PERMISSIONS__`                                                         | A `<uses-permission>` per permission the modules require and `android.permissions` lists |
| `__ANDROID_APPLICATION_ENTRIES__`                                                 | `android.metaData`, as `<meta-data>` elements                                            |
| `__ANDROID_ACTIVITY_ATTRIBUTES__`                                                 | `orientation`, and the start theme when `splash` is set                                  |
| `__ANDROID_INTENT_FILTERS__`                                                      | An intent filter per `scheme` entry                                                      |
| `__ANDROID_GRADLE_CLASSPATHS__`, `__ANDROID_GRADLE_PLUGINS__`                     | `android.gradlePlugins`                                                                  |
| `__ANDROID_SPLASH_STYLE__`, `__ANDROID_SPLASH_THEME_END__`                        | The start theme when `splash` is set                                                     |
| `__IOS_APP_HOOKS__`, `__ANDROID_APP_HOOKS__`                                      | `AppHooks` when the app's `native/` has one, else `CrosstiveAppHooks`                    |
| `__IOS_TEAM_SETTING__`                                                            | `ios.teamId`                                                                             |
| `__IOS_PODFILE_SETTINGS__`, `__IOS_FRAMEWORKS__`                                  | `ios.podfileVariables`, `ios.staticPods`, `ios.useFrameworks`                            |
| `__ANDROID_MAVEN_REPOSITORIES__`, `__ANDROID_MINIFY__`, `__ANDROID_VALUES__`      | The `android` keys of the same names                                                     |
| `__ANDROID_SIGNING_CONFIG__`, `__ANDROID_RELEASE_SIGNING__`                       | `android.signing`                                                                        |
| `__ANDROID_PROGUARD_RULES__`, `__ANDROID_SETTINGS__`, `__ANDROID_NATIVE_MERGES__` | What `native/android/` holds                                                             |
| `__WEB_FONT_FACES__`                                                              | `fonts`                                                                                  |
| `__WEB_MODULE_IMPORTS__`, `__WEB_MODULES__`                                       | An import of each installed module's web glue, and their names                           |
| `__PACKAGE_NAME__`                                                                | The app's npm package name (`create` only)                                               |
| `__CROSSTIVE_VERSION__`                                                           | The `crosstive` version the app depends on (`create` only)                               |
| `__ROUTER_VERSION__`                                                              | The newest `@crosstive/router` built for that version (`create` only)                    |

## Changing it

1. Start from the React Native template of the version in `app/package.json`
   (`@react-native-community/template`); keep the diff to it small.
   Its license is `LICENSE-react-native-template`; the CLI packages carry it.
2. Edit the files here, then update the CLI's golden snapshots:
   `UPDATE_GOLDEN=1 cargo test -p crosstive-cli`.
3. Render the example again and check it on both platforms:
   `bun run native` in `apps/example`, then `bun run check:ios`,
   `bun run check:android`, and `bun run check:web`.

`bun run native:check` at the repository root fails when `apps/example` no
longer matches the template.
