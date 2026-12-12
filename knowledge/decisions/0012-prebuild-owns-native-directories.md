# 0012: `prebuild` owns `ios/` and `android/` and is configured by `crosstive.json`

## Status

Accepted. Approved by Hyo on 2026-12-08.
[ADR 0021](0021-build-is-one-step.md) removes the `prebuild` command: what
this record says `prebuild` does is the first step of `crosstive build` and
`crosstive run`, and the record file is `.crosstive-native.json`.

## Context

The brief asks for a `prebuild` that creates and updates the native projects
from a config file and the installed modules' declarations, with no
config-plugin system that runs arbitrary JavaScript against them. It must be
safe to rerun and must offer `--check` for CI.

Two things have to be settled for that: how `prebuild` knows which files are
its own, and where the text for a permission prompt comes from.

## Decision

1. **`crosstive.json` at the app root is the only input an app developer
   edits.** It holds the app name, display name, version, the iOS bundle
   identifier, build number, and extra `Info.plist` strings, and the Android
   package and version code. Only `name` is required. An unknown key is an
   error. `crosstive schema config` prints its JSON Schema.
2. **`prebuild` renders the whole native project from a template compiled
   into the CLI.** It writes `.crosstive-prebuild.json` in `ios/` and
   `android/`: the list of files it wrote. On the next run it rewrites a
   listed file that differs, creates a missing one, and removes a listed file
   the template no longer has. It never touches a file that is not listed.
3. **A native directory without that record is refused**
   (`NATIVE_DIR_NOT_MANAGED`). `prebuild` does not adopt a hand-written
   project.
4. **Module requirements come from the spec.** `#[crosstive::requires]`
   reaches the app through the `spec.ir.json` each module ships. An Android
   value is a permission name and becomes a `<uses-permission>`. An iOS value
   is an `Info.plist` key; its text must be in `ios.infoPlist`, and `prebuild`
   fails with `IOS_INFO_PLIST_KEY_MISSING` before writing anything when it is
   not.
5. **There is no escape hatch.** Amended by
   [ADR 0018](0018-app-owned-native-folder.md): an app's own code and merged
   files live in `native/`. No hook, script, or patch file changes the
   rendered project. An app that needs a native change `crosstive.json`
   cannot express keeps its native directories by hand and does not run
   `prebuild`; autolinking still installs the modules, and `doctor` reports
   what the modules require.

## Evidence

- `apps/example/ios` and `apps/example/android` are `crosstive prebuild`
  output from `apps/example/crosstive.json` and five installed modules. The
  app builds and runs every check on a Pixel 2 and on the iOS simulator.
- Integration tests cover a first run, a rerun that changes nothing, an app
  rename, a module added after the first run, `--check`, `--clean` with and
  without `--yes`, an unmanaged directory, and each config error. Rendered
  files are compared with golden snapshots.
- Changing `android.package` and rebuilding failed until `prebuild` deleted
  `android/build/generated/autolinking`: React Native reruns autolinking only
  when a lockfile changes. `prebuild` now deletes that cache when it changes
  `android/`.

## Consequences

- A hand edit to a rendered file is lost on the next `prebuild`. `doctor`
  reports it first as `prebuild/config-drift`.
- Every native setting an app may change needs a key in `crosstive.json`, and
  each key is a public contract. [ADR 0014](0014-native-settings-in-crosstive-json.md)
  adds icons, start screens, URL schemes, entitlements, files, and Gradle
  plugins; extra Pod dependencies and build flavors have no key yet.
- A template change reaches an app when it upgrades the CLI and reruns
  `prebuild`; a React Native upgrade is a new template, not a manual diff.
- A module cannot change the native project beyond what the spec can declare.

## Alternatives

- **Config plugins that run module JavaScript.** Expressive, and the brief
  rules it out: it runs third-party code against the project and makes the
  result depend on execution order.
- **Patch the files React Native's template generated.** Keeps hand edits, and
  each patch must find its anchor in a file anyone may have changed.
- **Declarative patches in `crosstive.json`** (extra plist entries, manifest
  fragments, Gradle lines). A middle ground worth adding key by key when a
  real app needs one.
- **Text for iOS keys supplied by the module.** No missing-key error, and the
  prompt would describe the module instead of why this app asks.
