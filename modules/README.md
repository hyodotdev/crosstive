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
passes `bun run audit:parity`. Their pages are on the
[docs site](https://crosstive.hyo.dev/modules). Module rules are in [`knowledge/internal/04-modules.md`](../knowledge/internal/04-modules.md).

## What the Expo SDK has

Every module of the Expo SDK 58 has its counterpart here, apart from expo-gl.
Apple deprecated the OpenGL ES that it draws with. For your own shaders and 3D,
use [`react-native-webgpu`](https://github.com/wcandillon/react-native-webgpu),
which draws with Metal and Vulkan.

A new module goes through its own spec review
([Workflow](../knowledge/internal/04-modules.md#workflow)) before any
implementation, and a capability the runtime lacks is designed and built first.
Open an issue before you start one.

Covered under another name:

- `device` covers expo-device, expo-battery, and expo-local-authentication; `kv`
  covers AsyncStorage; `network` covers NetInfo.
- `composer` covers expo-mail-composer and expo-sms; `transfer` covers the
  downloads and uploads of expo-file-system; `barcode-scanner` covers the codes
  of expo-camera; `web-browser` covers expo-auth-session.
- `crosstive.json` covers expo-build-properties and the build-time half of
  expo-splash-screen (icon, start screen, schemes, entitlements).
- `updates` covers expo-updates, expo-manifests, and expo-fingerprint, with a web
  host of the app's own instead of a service.
- `app-intents` covers expo-app-intents, and `foldable` covers expo-hinge.
- `diagnostics` covers what expo-observe measures, without sending it anywhere.

`@crosstive/router` takes the place of expo-router, and React Native's `Linking`
and `StatusBar` that of expo-linking and expo-status-bar.

Not planned, because they conflict with the
[fixed decisions](../knowledge/internal/02-architecture.md#fixed-decisions)
(no dev client, no cloud service) or belong to Expo's own build system:
expo-dev-client, expo-dev-menu, expo-server, expo-brownfield, expo-asset,
expo-font, expo-blob. Assets go through React Native's own asset handling, and
fonts through `fonts` in `crosstive.json`.
