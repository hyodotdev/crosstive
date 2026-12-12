# Official modules

Each official module lives in `modules/<name>/` and publishes as
`@crosstive/<name>`:

```text
modules/<name>/
├── AGENTS.md
├── spec/                  # Spec crate: declarations only, approved before implementation
├── rust/                  # Rust implementation of a rust-kind module
├── ios/                   # Swift implementation of a platform-kind module
├── android/               # Kotlin implementation of a platform-kind module
├── src/ types/ generated/ # Generated TypeScript, C, C++, Rust, Swift, Kotlin, build files
├── Crosstive<Name>.podspec, react-native.config.js   # Generated
├── spec.ir.json           # Generated IR snapshot
├── crosstive-module.json
└── package.json
```

**Status:** `kv` and `crypto` (Rust) and every other module here (Swift,
Kotlin, or TypeScript, for the platforms each one names) are implemented and
pass `bun run audit:parity`. Their pages are on the
[docs site](https://crosstive.hyo.dev/modules). Module rules are in [`knowledge/internal/04-modules.md`](../knowledge/internal/04-modules.md).

## Planned modules

The catalog below maps the Expo SDK 58 modules to Crosstive modules, in the
order they can be built. It is a plan, not a promise: open an issue before you
start one. Each module
still goes through its own spec review
([Workflow](../knowledge/internal/04-modules.md#workflow)) before any
implementation. A batch that needs a runtime or generator capability builds
that capability first, under its own design review.

| Batch | Needs first                                                                         | Modules (Expo counterpart when the name differs)                                                                                                                                                                                                           |
| ----- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Nothing new                                                                         | `clipboard`, `keep-awake`, `network` (expo-network, NetInfo), `cellular`, `brightness`, `screen-orientation`, `screen-capture`, `store-review`, `speech`, the bars half of `system-ui` (expo-status-bar, expo-navigation-bar), `intent-launcher` (Android) |
| 2     | Nothing new; Rust implementations                                                   | `file-system`, `sqlite`                                                                                                                                                                                                                                    |
| 3     | Nothing new; events and permissions                                                 | `sensors` (accelerometer, gyroscope, magnetometer, barometer, light, pedometer, device motion)                                                                                                                                                             |
| 4     | The current screen on iOS, activity results on Android, app URL events              | `linking`, `web-browser`, `auth-session`, `sharing`, `mail-composer`, `sms`, `print`, `document-picker`, `splash-screen` (holds the start screen until the first frame)                                                                                    |
| 5     | Module-declared entitlements and background modes                                   | `notifications` (local first, then push), background `audio`, `contacts`, `calendar`, saving to `media-library`, `video-thumbnails`                                                                                                                        |
| 6     | Native views: a view attribute in the spec and Fabric components from the generator | `image`, `video`, `camera`, `maps`, `blur`, `linear-gradient`, `mesh-gradient`, `glass-effect`, `symbols`, `checkbox`, `gl`, `live-photo`                                                                                                                  |
| 7     | JavaScript running without a screen                                                 | `task-manager`, `background-task` (also replaces expo-background-fetch), background handling in `notifications`                                                                                                                                            |

Already covered:

- `device` covers expo-device, expo-battery, and the presence check of
  expo-local-authentication; `crypto` covers expo-crypto; `kv` covers
  AsyncStorage.
- `application`, `haptics`, `localization`, `location` (while the app is in
  use), `secure-store`, `image-picker`, `image-manipulator` (resizing),
  `apple-authentication`, `tracking-transparency`, and the background color of
  `system-ui` cover the Expo modules of the same name. `in-app-updates` wraps
  Google Play's update prompts, which have no Expo module.
- `audio` covers foreground recording and playback of expo-audio, and
  `media-library` covers reading photos from expo-media-library; batch 5
  keeps their background and saving halves.
- `crosstive.json` covers expo-build-properties and the build-time half of
  expo-splash-screen (icon, start screen, schemes, entitlements).

`@crosstive/router` takes the place of expo-router.

Not planned, because they conflict with the
[fixed decisions](../knowledge/internal/02-architecture.md#fixed-decisions)
(no dev client, no cloud service) or belong to Expo's own build system:
expo-dev-client, expo-dev-menu, expo-updates,
expo-manifests, expo-fingerprint, expo-server, expo-brownfield, expo-asset,
expo-font, expo-blob. Fonts and assets go through React Native's own asset
handling; a `crosstive.json` key for fonts can follow.

Decided case by case later: expo-widgets, expo-app-intents, expo-age-range,
expo-app-integrity, expo-observe, expo-hinge.
