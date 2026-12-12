# 0014: Native settings are declared in `crosstive.json`

## Status

Accepted on 2026-12-19. Hyo asked for it on 2026-12-09 and approved the keys
after they were built; they are a change to the `crosstive.json` format.

## Context

[ADR 0012](0012-prebuild-owns-native-directories.md) made `prebuild` the owner
of `ios/` and `android/` with no escape hatch, and listed what that left out:
app icons, start screens, entitlements, and anything else `crosstive.json`
had no key for. An app that needed one of those had to stop running
`prebuild`. That ruled out most real apps: a push entitlement, a URL scheme,
or a Firebase configuration file is a normal first-week need.

ADR 0012 named declarative settings, added key by key, as the middle ground.
This ADR adds the set most apps need at once.

## Decision

1. **New top-level keys:** `scheme` (URL schemes), `orientation` (`default`,
   `portrait`, `landscape`), `icon` (a square PNG of at least 1024 pixels),
   and `splash` (`backgroundColor`, optional `image` and `imageWidth`).
2. **New iOS keys:** `ios.infoPlist` takes any property-list value instead of
   text only; `ios.entitlements` writes `<name>.entitlements` and sets
   `CODE_SIGN_ENTITLEMENTS`; `ios.files` copies files into the app folder and
   adds them to the bundle's resources.
3. **New Android keys:** `android.adaptiveIcon` (`foregroundImage`,
   `backgroundColor`), `android.permissions`, `android.metaData`,
   `android.files` (copied into `android/app/`), and `android.gradlePlugins`
   (`id` and `classpath`).
4. **`prebuild` derives the files.** It resizes the images itself, so an app
   keeps one source image per use. It reads and checks every named file
   before it writes anything; a missing file, a non-PNG image, or an icon
   that is too small fails with `CONFIG_INVALID`.
5. **The output stays deterministic.** The same config and files give the
   same bytes, so `prebuild --check` and `doctor` keep detecting drift. A file
   added to the Xcode project gets an object id derived from its name and is
   sorted the way CocoaPods writes the project, so `pod install` does not
   make it drift.
6. **Native text stays in the template.** The launch screen, start theme,
   adaptive icon, and `onCreate` fragments live in `packages/template/parts/`;
   `prebuild` adds them only when a setting asks for them.
7. **Still no hook.** Every key is data. Nothing runs app or module code
   against the native projects.

## Evidence

- CLI tests render every key, check the files and image sizes, rerun with no
  change, and remove every derived file when the keys are dropped. They also
  cover a missing image and an image of the wrong shape.
- `apps/example` was rendered with every key and built in Release for the
  iOS 26.5 simulator and a Pixel 2 (Android 11), with all module checks
  passing; see the stage report for what was looked at on each device.

## Consequences

- The keys are public contract. Renaming one later is a breaking change of
  the config format.
- Module-declared needs beyond permissions and `Info.plist` keys
  (entitlements, background modes, manifest components) are not part of this
  ADR. Android library manifests already merge a module's components; iOS
  entitlements and background modes from a module need a spec attribute,
  proposed with the first module that needs them.
- A start screen stays up only while the app process starts. Keeping it until
  the first JavaScript frame needs a module that hides it.

## Alternatives

- **Config plugins that run JavaScript.** Ruled out by ADR 0012.
- **Raw fragments** (`Info.plist` XML, manifest XML, Gradle lines). Covers
  everything, but nothing validates them, and a fragment can conflict with
  the template in ways that only fail in Xcode or Gradle.
- **One key per SDK** (`firebase`, `maps`). Shorter for those SDKs, but
  Crosstive would track every SDK's setup; the generic keys cover them.
