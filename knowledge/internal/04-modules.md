# Module Guidelines

> **Priority: MANDATORY**
> Follow these rules when adding or changing a module under `modules/`.

A module is one Rust spec plus the code that implements it. The spec is
written, validated, and approved before the implementation starts.

Every module is official: it lives in `modules/`, publishes as
`@crosstive/<name>`, and arrives by pull request to this repository
([ADR 0015](../decisions/0015-one-official-module-set.md)). Docs, briefs, and
skills never guide an app developer to write or publish a module of their
own; they point to an issue or a pull request here.

## Two Kinds of Module

| Kind      | `kind` value | Logic lives in                           | Author needs Rust toolchain | Use when                                                    |
| --------- | ------------ | ---------------------------------------- | --------------------------- | ----------------------------------------------------------- |
| **Thick** | `"rust"`     | Rust                                     | Yes                         | The module has real logic: storage engines, crypto, parsing |
| **Thin**  | `"platform"` | Swift, Kotlin, and TypeScript on the web | Only to run the generator   | The module only calls platform APIs                         |

Choose thin unless the logic is shared across platforms and worth owning in
Rust. A module that is mostly platform calls with a little glue is thin.

```rust
/// Key-value storage backed by a Rust engine.
#[crosstive::module(name = "Kv", kind = "rust")]
pub trait Kv {
    /// Returns the stored value, or `None` when the key is missing.
    fn get(&self, key: String) -> Result<Option<String>, KvError>;
    async fn compact(&self) -> Result<CompactReport, KvError>;
}

/// Device information. Implemented in Swift and Kotlin.
#[crosstive::module(name = "Device", kind = "platform")]
pub trait Device {
    fn model(&self) -> String;
    #[crosstive::platforms(ios)]
    fn idfv_ios(&self) -> Option<String>;
    #[crosstive::event]
    fn battery_changed(&self) -> BatteryState;
}
```

The attribute shapes above are what the generator accepts today. They are a
public contract and are fixed at the
[Design Gate](./02-architecture.md#public-contract-design-gate). The full list
is in the
[spec convention](../../specs/module-spec/CONVENTION.md#attributes).

## Module Layout

```text
modules/<name>/
├── AGENTS.md               # Module-specific notes for agents
├── README.md               # Short introduction; links to the docs page and generated/reference.md
├── spec/                   # Spec crate: declarations only (every module)
├── rust/                   # Rust implementation crate (thick module only)
│   └── dist/               # Prebuilt libraries from `bun run build:rust`; not committed
├── ios/                    # Swift implementation (thin module)
├── android/                # Kotlin implementation (thin module)
├── web/index.ts            # TypeScript implementation on the web (thin module)
├── src/index.ts            # Generated TS facade
├── types/index.d.ts        # Generated TS declarations
├── generated/              # Generated C, C++, Rust, Swift, Kotlin, web glue, CMake, Gradle, reference.md
├── Crosstive<Name>.podspec # Generated
├── Package.swift           # Generated; SwiftPM manifest
├── react-native.config.js  # Generated
├── spec.ir.json            # Generated IR snapshot, committed
├── crosstive-module.json   # Status and declarations: permissions, plist keys, manifest entries, dependencies
└── package.json            # npm `@crosstive/<name>`; hand-written
```

`spec/` is the contract and the only input to the generator. It holds the
module trait and its types and no logic; the
[spec convention](../../specs/module-spec/CONVENTION.md#a-spec-holds-declarations-only)
lists what the generator rejects. A thick module's `rust/` crate depends on
`spec/` and implements the trait.

Each module package is a valid React Native library by itself and works with
React Native autolinking. The generator writes the build files; the author
writes `package.json`, which must carry the `codegenConfig` block shown in
[ADR 0009](../decisions/0009-react-native-packaging.md).

### What The Implementation Must Provide

The generated glue finds the implementation by name:

| Kind  | Where                     | Type the glue creates                                                                |
| ----- | ------------------------- | ------------------------------------------------------------------------------------ |
| Thick | `rust/src/lib.rs`         | `pub struct Implementation`, which implements the spec trait and `crosstive::Create` |
| Thin  | `ios/<Name>Module.swift`  | `final class <Name>Module: <Name>Spec` with `init() throws`                          |
| Thin  | `android/<Name>Module.kt` | `class <Name>Module : <Name>Spec` in package `io.github.hyodotdev.crosstive.<name>`  |

A thick module's `lib.rs` re-exports its spec crate as `spec` and calls
`crosstive::glue!();`, which includes the generated C ABI. A thin Android
module adds its permissions in `android/AndroidManifest.xml` and its Gradle
dependencies in `android/dependencies.gradle`; both are optional. A thin
module that leaves something running stops it in `javaScriptStopped()`, in
Swift and in Kotlin; a reload calls it.

`specs/module-spec/fixtures/echo` (thick) and `fixtures/host` (thin) are
complete examples of each kind.

## Workflow

Every module goes through two phases, in order. The reasons are in
[ADR 0006](../decisions/0006-spec-and-implementation-split.md).

### Phase 1: Spec

No implementation exists or is needed in this phase.

1. Scaffold: `crosstive module new <name> --kind rust|platform`. It writes
   the layout above with one example member, the conformance suite, and
   `"status": "spec"`.
2. Write the trait and its types in `spec/`, with a `///` comment on every
   item. Declare permissions and native dependencies (see
   [Native Declarations](#native-declarations)).
3. Set `"status": "spec"` in `crosstive-module.json`.
4. Run `bun run generate`. It checks the spec and writes the IR snapshot and
   every generated file.
5. Run `cargo check -p <spec crate>` and `bun run audit:spec-semver`.
6. Open the spec for Hyo's review through the
   [Design Gate](./02-architecture.md#public-contract-design-gate). The review
   reads `spec/` and the generated `.d.ts`.

A new module's approved spec merges by itself. While its status is `spec`,
`audit:parity` reports the module as spec-only and the release workflow
refuses to publish it.

### Phase 2: Implementation

Start only after the spec is approved.

**Thin module**

1. Implement the generated Swift protocol in `ios/` and the generated Kotlin
   interface in `android/`. Platform-only members are implemented on their
   platform only.
2. Implement the web in `web/index.ts`: one export per member that runs on
   the web, named as JavaScript calls it (`onX(listener)` returning
   `{remove()}` for an event). The generated glue checks it against the
   facade's interface, and the runtime checks arguments and results with the
   native rules. Throw module errors with `moduleError` from
   `crosstive/src/web`; export `async start()` to read what the browser
   reports only asynchronously. A member the browser cannot provide is
   limited in the spec, not stubbed.
3. Complete the [Module Parity Checklist](#module-parity-checklist), then set
   `"status": "implemented"`.

**Thick module**

1. Implement the trait in `rust/`, with unit tests. The crate depends on
   `spec/` and does not redeclare the trait.
2. Build the prebuilt artifacts with `bun run build:rust`: an XCFramework for
   iOS and tvOS device and simulator, a static library per Android ABI, and a
   WebAssembly module for the web, under `rust/dist/`. App developers consume
   these and never compile Rust. On the web the module runs on the page's one
   thread: an async member cannot wait, and a member that sleeps or starts a
   thread fails there; mark such a member `#[crosstive::platforms(android, ios)]`.
3. Complete the [Module Parity Checklist](#module-parity-checklist), then set
   `"status": "implemented"`.

A thick module that needs a platform capability calls a thin module's
Swift/Kotlin implementation through a generated Rust proxy. It does not embed
its own platform code. The proxy is not built yet.

An implementation commit never edits `spec/` or `spec.ir.json`. When the
implementation shows the spec is wrong, stop and return to Phase 1 with the
change.

### Changing an Implemented Module

The two phases share one draft PR, because a published module must not export
a member with nothing behind it.

1. Commit the spec change alone: `spec/`, then `bun run generate` and
   `bun run generate:check`.
2. Run `bun run audit:spec-semver`. Removing a member, changing a type, adding
   a required argument, or removing an enum value is a breaking change.
3. Get the spec commit approved.
4. Rewire every layer in the checklist, update the module's docs page and the
   next release card, and run `bun run audit:parity`.

Feature work never edits a version field; see
[Version File Management](./06-git-deployment.md#version-file-management).

## Native Declarations

What a member needs from the app is declared on it, never applied by hand:

```rust
#[crosstive::requires(ios = "NSFaceIDUsageDescription", android = "android.permission.USE_BIOMETRIC")]
async fn authenticate(&self, reason: String) -> Result<bool, DeviceError>;
```

The iOS value is an `Info.plist` key whose text the app supplies in
`crosstive.json`; the Android value is a permission name. The declaration
reaches the app in the module's `spec.ir.json`. Every `crosstive build` applies
it, `crosstive doctor` reports one that is missing, and
`crosstive modules list` prints them
([ADR 0012](../decisions/0012-prebuild-owns-native-directories.md)). A module
must not ship a script that edits the host app's native files.

### What An SDK Needs From The App

A module that wraps a third-party SDK declares the rest in
`crosstive-module.json`
([ADR 0026](../decisions/0026-modules-declare-sdk-needs.md)):

| Field                | Holds                                                                         | Applied by                                                     |
| -------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `ios.packages`       | Swift packages the implementation imports: `url`, `version`, `products`       | `bun run generate`, into `Package.swift` and the podspec       |
| `ios.urlSchemes`     | Schemes that return to the app; `${Key}` is the text of an `Info.plist` key   | Every build, into `CFBundleURLTypes`                           |
| `ios.queriedSchemes` | Schemes of other apps the module opens                                        | Every build, into `LSApplicationQueriesSchemes`                |
| `android.values`     | Names the app sets in `android.values`; the module's manifest reads `${name}` | Every build; without one it fails with `ANDROID_VALUE_MISSING` |

`android.mavenRepositories` lists `https://` Maven repositories that hold the
module's dependencies; every build adds them after the app's own. Rules a
shrunk release build needs go in `android/consumer-rules.pro`, which the
generated Gradle file applies.

A scheme may also hold an Xcode build setting, such as
`nidlogin.$(PRODUCT_BUNDLE_IDENTIFIER)`, which Xcode fills in.

A key that `${Key}` names is also one the module requires with
`#[crosstive::requires]`, so the app sets it once.

### What A Module Publishes

A module's `package.json` lists what it ships in `files`: `src`, `types`,
`generated`, its implementation (`ios` and `android`, or `rust/dist`), the
podspec, `Package.swift`, `react-native.config.js`, `spec.ir.json`, and
`crosstive-module.json`. `audit:parity` fails when one is missing. A rust-kind
module publishes its prebuilt libraries, not its Rust source, so the app needs
no Rust toolchain; `scripts/pack-npm.mjs` refuses to pack one whose
`rust/dist/` is incomplete.

## Module Parity Checklist

A member that exists in the generated types but is not wired end to end is a
phantom API: it type-checks, then does nothing or throws at runtime. Every
layer below must exist for **every member in the IR** before a change ships.
`bun run audit:parity` enforces it for every module whose status is
`implemented`. It also fails a module whose status is `spec` when every layer
already exists, so the status cannot go stale.

```text
Rust spec ─► IR ─► generated TS / C++ / Swift / Kotlin ─► implementation ─► tests, docs, conformance, example
 (spec/)          (never hand-edited)                      (rust/ or ios/ + android/ + web/)
```

| Layer          | Thick module (`rust`)                    | Thin module (`platform`)                               |
| -------------- | ---------------------------------------- | ------------------------------------------------------ |
| Implementation | Rust `impl` of the trait in `rust/`      | Swift, Kotlin, **and** web TypeScript implementations  |
| Boundary glue  | Generated C++ glue, web glue             | Generated C++ glue, Swift bridge, JNI bridge, web glue |
| TypeScript     | Generated facade exports the member      | Generated facade exports the member                    |
| Unit tests     | Rust test per member in `rust/tests/`    | Swift and Kotlin tests where the platform allows       |
| Docs           | Docs page with `generated: api <name>`   | Same                                                   |
| Conformance    | A step in `packages/conformance/suites/` | Same                                                   |
| Example        | `apps/example` runs the module's suite   | Same                                                   |

`audit:parity` checks each cell except the Swift and Kotlin tests, which do
not exist yet: a thin module is verified by its conformance suite on device.
It also rejects a stub that only fails, and a `package.json` whose
`codegenConfig` does not carry the names the generated build files use. The
docs layer is the module's page under `packages/docs/content/modules/`: it
names the generated API reference, so every member is on it.

### Platform Suffix Rule

The suffix decides which implementations are required:

- `_ios` / `IOS` → Swift implementation only. Do not add a Kotlin stub.
- `_android` / `Android` → Kotlin implementation only. Do not add a Swift stub.
- No suffix → both.

Wiring a platform-only member into the other platform is a bug, not extra
coverage. The generator defines once what a platform-only member does on the
other platform: it returns `null`, which its TypeScript type includes, an event
never fires, and an async member rejects with code `unavailable`. A member that
throws there would close a release app.

`platforms(...)` names where a call has an effect, and the tables in the docs
come from it. Limit a member that could only do nothing or fail on a platform;
keep one whose answer is true there, such as a battery without a level.

### Failure Modes To Check For

1. **Phantom member**: declared in the spec and generated, with no
   implementation behind it.
2. **Stub that throws**: an implementation exists but only raises "not
   implemented". An approved member with no implementation yet belongs to a
   module whose status is `spec`, or to an open draft PR; it never ships.
3. **One-platform thin member**: an unsuffixed member implemented in Swift but
   not Kotlin, or the reverse.
4. **Undocumented member**: wired and tested but absent from the docs page or
   conformance definitions.
5. **Stale generated output**: the spec changed and `bun run generate` was not
   run, so bindings describe the old contract.

## Conformance

`packages/conformance` defines each module's behavior as data: steps with
their arguments, the expected result, or the expected error code. The same
suite runs as a Rust test for a thick module and on the iOS simulator and an
Android device through `apps/example`. The format is in
[`packages/conformance/README.md`](../../packages/conformance/README.md).

- A case that needs the device in a certain state declares it in `needs`. A
  run that cannot arrange it reports the case as `BLOCKED`; that is not a
  pass.
- A conformance report names the `suiteVersion` and the runtime and spec
  versions it verified. A "conforms" claim without those versions is not
  accepted.
- An error only a damaged file or a failing system call can cause is covered
  by the module's own tests, and its `AGENTS.md` says so.

## Examples Show Clean Library Usage

Example code is what users copy, so it must read like plain library usage:
calls, values derived from library state, and per-event UI. No refs, maps,
queues, timers, retries, or ordering patches that exist only to keep the
example correct.

When an example needs that bookkeeping, the gap is in the library. Design the
abstraction in the module or runtime, test it, and cut the example back to
plain usage. Patching the example is the wrong fix. A review loop that keeps
finding new race conditions in an example is the signal to stop and move the
logic. A new public abstraction goes through the
[Design Gate](./02-architecture.md#public-contract-design-gate).

`apps/example` adds one more rule: it stays exactly what `crosstive create` and
`crosstive build` produce. A native file that needs a hand edit is a CLI
defect; fix the CLI or the template.

### Example Dependency Mode

`examples-versions.jsonc` selects whether an example uses local monorepo source
(`"local"`, the default) or a published version. Use a published version to
reproduce a user's report; switch back before committing.

## Cross-Package Verification

A change to a runtime (`crates/crosstive-runtime`, `packages/core`) or to the
generator can break every module while its own
tests pass. Before committing such a change:

1. Run `bun run generate` and `bun run generate:check`.
2. Build and test every official module on both platforms.
3. Run `apps/example` on both platforms: `bun run check:ios <simulator-udid>`
   and `bun run check:android <adb-serial>` in `apps/example`. Each builds the
   release app, runs every check on the device, and fails on the first `FAIL`.

Report any step that could not run as `BLOCKED (unverified)`.
