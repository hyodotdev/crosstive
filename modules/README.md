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

**Status:** every module here is implemented for the platforms it names and
pass `bun run audit:parity`. Their pages are on the
[docs site](https://crosstive.hyo.dev/modules). Module rules are in [`knowledge/internal/04-modules.md`](../knowledge/internal/04-modules.md).

## Planned modules

The Expo SDK 58 modules that have no Crosstive module yet. It is a plan, not a
promise: open an issue before you start one. Each module goes through its own
spec review ([Workflow](../knowledge/internal/04-modules.md#workflow)) before any
implementation, and a capability the runtime lacks is designed and built first.

| Needs first                         | Expo modules without a counterpart                                                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nothing new                         | expo-cellular, expo-intent-launcher, expo-navigation-bar                                                                                                              |
| A view of its own                   | expo-camera beyond scanning, expo-maps, expo-blur, expo-linear-gradient, expo-mesh-gradient, expo-glass-effect, expo-symbols, expo-checkbox, expo-gl, expo-live-photo |
| JavaScript running without a screen | expo-task-manager, expo-background-task, background handling in `notifications`, location while the app is closed                                                     |

Covered under another name:

- `device` covers expo-device, expo-battery, and expo-local-authentication; `kv`
  covers AsyncStorage; `network` covers NetInfo.
- `composer` covers expo-mail-composer and expo-sms; `transfer` covers the
  downloads and uploads of expo-file-system; `barcode-scanner` covers the codes
  of expo-camera; `web-browser` covers expo-auth-session.
- `crosstive.json` covers expo-build-properties and the build-time half of
  expo-splash-screen (icon, start screen, schemes, entitlements).

`@crosstive/router` takes the place of expo-router, and React Native's `Linking`
and `StatusBar` that of expo-linking and expo-status-bar.

Not planned, because they conflict with the
[fixed decisions](../knowledge/internal/02-architecture.md#fixed-decisions)
(no dev client, no cloud service) or belong to Expo's own build system:
expo-dev-client, expo-dev-menu, expo-updates,
expo-manifests, expo-fingerprint, expo-server, expo-brownfield, expo-asset,
expo-font, expo-blob. Fonts and assets go through React Native's own asset
handling; a `crosstive.json` key for fonts can follow.

Decided case by case later: expo-widgets, expo-app-intents, expo-age-range,
expo-app-integrity, expo-observe, expo-hinge.
