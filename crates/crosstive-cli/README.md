# crosstive-cli

The `crosstive` command line tool. It creates a React Native app with the
Crosstive runtime, keeps the app's `ios/`, `android/`, and `web/` in step with
`crosstive.json` and the installed modules, and gives module authors the
generator.

```bash
npx crosstive create my-app
cd my-app && npm install
npx crosstive add device && npm install
npx crosstive run ios
npx crosstive doctor
```

**Owner:** `crates/crosstive-cli`. **Status:** every command below exists and
is tested, and ships in the npm package `crosstive`. Commands, flags, exit codes, error codes, finding
IDs, and the `crosstive.json` format are public contracts: Hyo approved them on
2026-12-08, and a change goes through the
[Public Contract Design Gate](../../knowledge/internal/02-architecture.md#public-contract-design-gate).

The CLI has no bundler and no compiler of its own, and it does not submit to
a store: `build` and `run` start React Native's and Xcode's own tools. No
command uses the network except `add` and `create`, which look up versions in
the npm registry, `build-rust`, which runs `rustup target add`
and `cargo build --locked`, and `build` and `run`, through the tools they
start.

## Commands

| Command                                   | Writes files                              | For            |
| ----------------------------------------- | ----------------------------------------- | -------------- |
| `crosstive create <dir>`                  | The new app directory                     | App developers |
| `crosstive build <platform>`              | That platform's native directory          | App developers |
| `crosstive run <platform>`                | `ios/` or `android/`                      | App developers |
| `crosstive add <modules...>`              | `package.json`                            | App developers |
| `crosstive updates key`                   | `crosstive-updates.key`, `.gitignore`     | App developers |
| `crosstive updates export <platforms...>` | `build/updates/`                          | App developers |
| `crosstive updates runtime <platform>`    | No                                        | App developers |
| `crosstive modules list`                  | No                                        | App developers |
| `crosstive doctor`                        | No                                        | Everyone       |
| `crosstive module new <name>`             | `modules/<name>/` and a conformance suite | Contributors   |
| `crosstive generate`                      | Each module's generated files             | Contributors   |
| `crosstive build-rust`                    | Each Rust module's `rust/dist/`           | Contributors   |
| `crosstive init --role <role>`            | No                                        | AI agents      |
| `crosstive schema [command]`              | No                                        | Scripts, docs  |

Every command takes `--json` and `--help`. Commands that read a project take
`--root <dir>` (default: the current directory).

### `crosstive create <dir>`

Writes a React Native app on the New Architecture: the JavaScript entry files,
`crosstive.json`, and the `ios/`, `android/`, and `web/` projects a build
renders.
The directory name becomes the app name (`my-app` → `MyApp`); the bundle
identifier and Android package start as `com.example.<name>`.

| Flag                       | Meaning                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `--template <name>`        | App template. Only `default` exists                                      |
| `--package-manager <name>` | `npm`, `yarn`, `pnpm`, or `bun`: the one the printed next steps name     |
| `--yes`                    | Write into a directory that is not empty; template files replace its own |

It does **not** install dependencies or create a Git repository; it prints
those steps. Writing into a directory that holds files
is destructive and exits `3` without `--yes`.

### `crosstive build`

`crosstive build <platform>` builds the app for `android`, `ios`, `tvos`, or
`web` in three steps, so none is left to remember. A new app's `web` script
is `crosstive build web`.

1. **The native project.** Reads `crosstive.json`, `native/`, and the
   Crosstive modules among the app's dependencies, renders the native
   template, and makes the platform's directory match: it creates missing
   files, updates changed ones, and removes files an earlier build wrote that
   the template no longer has.
2. **The native libraries.** On iOS, React Native's SwiftPM setup
   (`react-native spm`), or `pod install` for an app that builds with
   CocoaPods, and then only when the `Podfile`, `package.json`, or a lockfile
   changed since the last install. tvOS always builds with CocoaPods.
3. **The compiler.** React Native's `build-android`, `build-ios`, or `bundle`
   for the web, and `xcodebuild` on the workspace in `tvos/`. An argument or
   flag `build` does not have goes to that tool:
   `npx crosstive build android --mode release` writes the App Bundle. With
   no argument, tvOS builds for the Apple TV simulator.

| Flag           | Meaning                                                                     |
| -------------- | --------------------------------------------------------------------------- |
| `--no-compile` | Stop after step 2, for a build in Xcode, Android Studio, or your own script |
| `--check`      | Write and compile nothing; list what step 1 would change, exit `1` if any   |
| `--clean`      | Delete the native directory first. Needs `--yes`                            |
| `--yes`        | Confirm `--clean`                                                           |

What step 1 does:

- **From the modules:** each `Info.plist` key a module requires on iOS, and a
  `<uses-permission>` for each permission one requires on Android.
- **It never guesses text.** A required `Info.plist` key must have its text
  under `ios.infoPlist` in `crosstive.json`; otherwise the command fails with
  `IOS_INFO_PLIST_KEY_MISSING` and changes nothing.
- **It owns the directories it created.** Each holds
  `.crosstive-native.json`, the list of files a build wrote. Edits to
  those files are replaced on the next build. Files it did not write (`Pods/`,
  build output, `local.properties`) are left alone.
- **It refuses a directory it did not create** (`NATIVE_DIR_NOT_MANAGED`). An
  existing React Native app builds with React Native's own commands:
  autolinking installs the modules, and `doctor` reports the keys to add by
  hand.
- **Safe to rerun:** a second build with unchanged inputs changes no file.
- **One cache is cleared:** when a build changes `android/`, it deletes
  `android/build/generated/autolinking`. React Native reruns autolinking only
  when a lockfile changes, so a new `android.package` would otherwise build
  against the old one.

It does **not** run code from a module. A tool that fails stops the command
with `COMMAND_FAILED`; the tool's own output says why. With `--json`, the
tools' output goes to stderr and stdout holds
`{ok, data: {platform, modules, changes}}`.

#### `crosstive.json`

```json
{
  "name": "MyApp",
  "displayName": "My App",
  "version": "1.2.0",
  "scheme": ["myapp"],
  "icon": "assets/icon.png",
  "splash": { "backgroundColor": "#FFFFFF", "image": "assets/splash.png" },
  "ios": {
    "bundleIdentifier": "dev.example.myapp",
    "buildNumber": "7",
    "infoPlist": {
      "NSFaceIDUsageDescription": "Confirms it is you before showing the key."
    },
    "entitlements": { "aps-environment": "development" }
  },
  "android": {
    "package": "dev.example.myapp",
    "versionCode": 7,
    "permissions": ["android.permission.CAMERA"]
  }
}
```

The other keys include `orientation`, `ios.files`, `ios.packageManager`,
`android.adaptiveIcon`, `android.metaData`, `android.files`, and
`android.gradlePlugins`; the
[build page](../../packages/docs/content/cli/build.md#what-each-setting-changes)
says what each changes. Only `name` is required. An unknown key is an error, so a typo cannot be
silently ignored. `crosstive schema config` prints the JSON Schema with every
rule and default.

`ios.packageManager` is `swiftpm` or `cocoapods`: what builds the iOS app's
native libraries. Unset means `swiftpm`, and `cocoapods` for an app on
react-native-tvos, which publishes no SwiftPM frameworks; `swiftpm` there is
`CONFIG_INVALID`. `ios.useFrameworks`, `ios.staticPods`, and
`ios.podfileVariables` are `Podfile` settings and are `CONFIG_INVALID` with
SwiftPM.

### `crosstive run`

`crosstive run ios` or `crosstive run android` does steps 1 and 2 of
[`build`](#crosstive-build), then compiles and starts the app with React
Native's `run-ios` or `run-android`. A new app's `ios` and `android` scripts
are these commands. A flag `run` does not have goes to React Native's
command: `npm run ios -- --device "My iPhone"`.

A step that fails stops the command with `COMMAND_FAILED`; the tool's own
output says why. With `--json`, the tools' output goes to stderr and stdout
holds `{ok, data: {platform, changes}}`.

### `crosstive add <modules...>`

Adds official modules to the app's `package.json`, each pinned to its newest
version that was built for the app's `crosstive`, which it looks up in the npm
registry (`npm_config_registry`). Without an answer it takes the version released
with `crosstive`, or the later patch the app has, and says so; `newest` is then
`false` in the JSON. It also moves the app's other Crosstive packages, and adds
`crosstive` when the app lacks it. `router` and `ui` bring the React Native libraries they need, when the
app has none. It then prints the commands to run next: the install command for the
lockfile it found, then `crosstive run` for each platform this machine
builds. An app without a `crosstive.json` gets `doctor` instead, and on macOS
`pod install`.

```bash
npx crosstive add kv device
```

### `crosstive updates key`

Writes `crosstive-updates.key`, the private key that signs the updates of an
app with `@crosstive/updates`, and lists it in `.gitignore`. Prints the public
key for `updates.publicKey` in `crosstive.json`. When the file exists it only
prints.

### `crosstive updates export <platforms...>`

Writes the JavaScript and the images of the app as a signed update into
`build/updates/`, which goes to the web host that `updates.url` names. It
starts the app's React Native CLI and the Hermes compiler, and uploads
nothing. `--built-in` writes an update without files, which sends apps back
to the JavaScript they were installed with. `--runtime <id>` stops with
`UPDATES_RUNTIME` when the native code here is not the one in the store.

```bash
npx crosstive updates export ios android --message "Fixes the checkout"
```

The private key comes from the environment variable `CROSSTIVE_UPDATES_KEY`,
or from `crosstive-updates.key`.

### `crosstive updates runtime <platform>`

Prints the ID of the app's native code. An update runs only in apps with the
ID it was exported for. `--json` adds `parts`, the files and package versions
the ID is made of.

### `crosstive modules list`

Lists the Crosstive modules among the app's `dependencies` and
`devDependencies`: package, version, kind, platforms, and the permissions and
`Info.plist` keys each requires, with the members that need them. It reads
`node_modules` and writes nothing.

### `crosstive doctor`

Runs the checks in [Finding IDs](#finding-ids) and prints each finding with the
file, the line when known, and the fix. In an app it checks the tools, the New
Architecture setting, `crosstive.json`, the native projects, and the installed
modules; in a repository with `modules/` it checks the specs and the generated
files. It writes nothing and does not run a build.

A check that cannot run on this machine is listed under `notCheckedLocally`
with the reason, instead of passing silently: a tool that is not installed, an
`ios/` directory that does not exist yet. Read that list even when the exit
code is `0`.

### `crosstive module new <name>`

Scaffolds `modules/<name>/` with one working member, `greet`, wired through
every layer: the spec crate, the implementation (`rust/` for `--kind rust`;
`ios/` and `android/` for `--kind platform`), a test, the README, a conformance
suite in `packages/conformance/suites/`, and `crosstive-module.json` with
`"status": "spec"`. It then runs the generator, so the bindings exist. A
repository with no root `Cargo.toml` gets a workspace manifest.

| Flag            | Meaning                                                                 |
| --------------- | ----------------------------------------------------------------------- |
| `--kind <kind>` | Required. `rust`: one Rust implementation. `platform`: Swift and Kotlin |

It does **not** build the module, add it to an app, or publish it, and it fails
with `MODULE_EXISTS` instead of replacing a file.

### `crosstive generate`

Reads every module's `spec/` crate and writes its generated files: the IR
snapshot, the TypeScript facade and declarations, the C header, the C++, Swift,
Kotlin, and Rust glue, and the build files. It removes files in `generated/`
that the generator no longer writes.

| Flag      | Meaning                                                      |
| --------- | ------------------------------------------------------------ |
| `--check` | Write nothing; exit `1` when a generated file is out of date |

It parses the spec; it does not compile it. Run `cargo check` for that.

### `crosstive build-rust`

Builds, for each module implemented in Rust, the libraries an app links: an
XCFramework with a device slice and an arm64 + x86_64 simulator slice, and one
static library per Android ABI, under the module's `rust/dist/`.

| Flag                  | Meaning                                                              |
| --------------------- | -------------------------------------------------------------------- |
| `--module <name>`     | Build this module only. Repeat for more. Default: every module       |
| `--platform <id>`     | `ios` or `android`. Repeat for more. Default: every platform         |
| `--android-abi <abi>` | `arm64-v8a`, `armeabi-v7a`, `x86`, or `x86_64`. Repeat. Default: all |

It needs rustup, Xcode for iOS, and the Android NDK for Android. Build progress
goes to stderr. It uses the network to add the Rust targets the build needs and
the toolchain lacks, and as far as `cargo build --locked` does.

### `crosstive init --role <role>`

Prints a Markdown brief for an AI coding agent to stdout: the commands to run,
the rules, and how to read results. Roles: `app` and `module-author`. It
creates no file; redirect the output where your agent reads instructions.

### `crosstive schema [command]`

Prints the JSON Schema of a command's input (`crosstive schema modules list`),
of `crosstive.json` (`crosstive schema config`), or, with no argument, of
everything plus the exit codes, error codes, and finding IDs. Flag names are
camelCase keys; `x-flag` gives the flag as typed and `x-position` the index of
a positional argument. It reads no file and no network, and the docs flag
tables are built from it.

## Usage

### People

Run a command with no `--json` for readable output. Results go to stdout;
errors and progress go to stderr. `--help` after any command lists its flags.

### Scripts and agents

Pass `--json`. Stdout then holds exactly one JSON object and stderr holds
progress only, so the output always parses:

```json
{ "ok": true, "data": { "changes": [] } }
```

```json
{ "ok": false, "error": { "code": "CONFIG_INVALID", "message": "..." } }
```

- Match on `error.code` and on a finding's `id`. Messages are for people and
  may change.
- `ok: true` means the command ran to the end. `doctor` and `--check` then
  report their verdict in `data` and in the exit code: `doctor --json` with an
  error-level finding prints `ok: true` and exits `1`.
- No command opens a prompt. A destructive action without `--yes` exits `3`.

### CI

```bash
crosstive build ios --check  # ios/ matches crosstive.json; one run per platform
crosstive generate --check   # generated files match the specs
crosstive doctor --json      # no error-level finding
```

All three write nothing. Pin the `crosstive` version so the rules and output
stay the same between runs.

## Exit Codes

| Code | Meaning                                                                                     |
| ---- | ------------------------------------------------------------------------------------------- |
| `0`  | Success. For `doctor`: no error-level finding. For `--check`: no change needed              |
| `1`  | Failure. For `doctor`: at least one error-level finding. For `--check`: a file would change |
| `2`  | Invalid usage: an unknown command or flag, or input that fails its schema                   |
| `3`  | Confirmation required: a destructive action was requested without `--yes`                   |

Warnings never change the exit code.

## Error Codes

| Code                         | Meaning                                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `INVALID_USAGE`              | Unknown command or flag, a missing value, or a value outside the allowed set. Exit code `2`                                  |
| `CONFIRMATION_REQUIRED`      | A destructive action was requested without `--yes`. Exit code `3`                                                            |
| `CONFIG_NOT_FOUND`           | The project has no `crosstive.json`                                                                                          |
| `CONFIG_INVALID`             | `crosstive.json` is not valid JSON, has an unknown key, or holds a value that breaks its rule                                |
| `DEPENDENCIES_NOT_INSTALLED` | A dependency in `package.json` is not in `node_modules`, so installed modules cannot be read                                 |
| `MODULE_UNKNOWN`             | `add` was given a name that is not an official module                                                                        |
| `MODULE_INVALID`             | An installed module's `spec.ir.json` is not a module IR this CLI version reads, or its `crosstive-module.json` breaks a rule |
| `IOS_INFO_PLIST_KEY_MISSING` | An installed module needs an `Info.plist` key that `ios.infoPlist` in `crosstive.json` does not set                          |
| `ANDROID_VALUE_MISSING`      | An installed module needs a value that `android.values` in `crosstive.json` does not set                                     |
| `UPDATES_KEY`                | The private key of the app's updates is missing, is not one, or does not belong to `updates.publicKey`                       |
| `UPDATES_RUNTIME`            | The app's native code is not the one `updates export --runtime` names, so installed apps cannot run the update               |
| `NATIVE_DIR_NOT_MANAGED`     | `ios/` or `android/` exists but Crosstive did not create it                                                                  |
| `MODULE_EXISTS`              | `module new` found the module directory or one of its files already there                                                    |
| `NO_MODULES`                 | No module directory with a `spec/` crate exists under the root                                                               |
| `SPEC_INVALID`               | A module spec has errors; the message lists each with its file and line                                                      |
| `BUILD_FAILED`               | `build-rust` could not build a library                                                                                       |
| `COMMAND_FAILED`             | `run` started a tool that failed or could not start; the tool's own output says why                                          |
| `NO_PROJECT`                 | `doctor` found neither a React Native app nor a repository with `modules/`                                                   |
| `IO_ERROR`                   | A file could not be read or written                                                                                          |
| `BINARY_NOT_FOUND`           | The npm launcher found no prebuilt binary for this operating system and CPU                                                  |

## Finding IDs

An ID is `<area>/<problem>`. It never changes meaning and is never reused. An
**error** is something the checkout proves and makes `doctor` exit `1`; a
**warning** is something it suggests but cannot settle.

| ID                                   | Level   | Without this check                                                                                              |
| ------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------- |
| `env/node-version-unsupported`       | error   | Metro and the React Native CLI fail to start, or fail later with a syntax error                                 |
| `env/xcode-version-unsupported`      | error   | `pod install` stops, or the iOS build fails in React Native's own sources                                       |
| `env/cocoapods-version-unsupported`  | error   | `pod install` fails or writes a project that does not build                                                     |
| `env/jdk-version-unsupported`        | error   | Gradle cannot compile React Native's Android sources                                                            |
| `env/ndk-not-installed`              | warning | The first Android build downloads the NDK, or fails when it cannot                                              |
| `rn/new-architecture-disabled`       | error   | Crosstive modules are C++ TurboModules; with the New Architecture off they are never registered                 |
| `rn/react-native-duplicated`         | error   | The app stops at launch: a second React Native beside react-native-tvos registers no native components          |
| `config/invalid`                     | error   | `crosstive build` and `crosstive run` refuse to run                                                             |
| `native/config-drift`                | error   | The native project does not match `crosstive.json` and the modules, so the app builds with stale values         |
| `native/directory-unmanaged`         | warning | A build refuses the directory, and `crosstive.json` changes never reach it                                      |
| `modules/runtime-missing`            | error   | Every module fails to build: the runtime's headers and native libraries are absent                              |
| `modules/runtime-version-mismatch`   | error   | A module built against another runtime version fails to compile or misreads data at run time                    |
| `modules/ios-info-plist-key-missing` | error   | iOS terminates the app when the module first uses the protected capability                                      |
| `modules/android-permission-missing` | error   | Android refuses the call the permission protects                                                                |
| `modules/android-value-missing`      | error   | `crosstive build android` refuses to run, and a hand-run Gradle build stops without saying where the value goes |
| `modules/font-missing`               | error   | Text in the font falls back to the system's, and an icon is an empty box                                        |
| `modules/prebuilt-library-missing`   | error   | The app fails to link the module's Rust library                                                                 |
| `generate/spec-invalid`              | error   | Nothing can be generated from the spec                                                                          |
| `generate/drift`                     | error   | The bindings in the repository are not what the spec says, so types and native code disagree                    |

Where the required versions come from:

- **Node.js, Xcode, JDK:** the installed `react-native` package states them
  (`engines.node`, `min_xcode_version_supported`, the Gradle plugin's
  `jvmToolchain`). `doctor` reads them there, so it follows the React Native
  version the app uses.
- **CocoaPods:** 1.13 or newer, except 1.15.0 and 1.15.1, as React Native's app
  template pins in its `Gemfile`. Not checked for an app that builds with
  SwiftPM.
- **NDK:** `ndkVersion` in the app's `android/build.gradle`.

## Development

```bash
cargo test -p crosstive-cli                    # unit and integration tests
UPDATE_GOLDEN=1 cargo test -p crosstive-cli    # rewrite tests/golden/ after an intended change
```

- `src/cli.rs` declares every command and flag once; the parser, `--help`,
  `schema`, and the docs read that table.
- `build.rs` embeds `packages/template` into the binary. `create` writes
  `packages/template/app` once; every build renders
  `packages/template/native`.
- The integration tests in `tests/cli.rs` run the built binary in temporary
  directories. Each `doctor` check has a test that breaks a project on purpose
  and asserts the finding ID.

CLI conventions are in
[`knowledge/internal/08-cli.md`](../../knowledge/internal/08-cli.md).
