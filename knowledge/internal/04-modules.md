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

The glue creates the class at the first call from JavaScript, or when the app
starts for a module that sets [`startsAtLaunch`](#starting-with-the-app). Its
members run on any thread, so the class guards its own state.

Async members of one module start in the order JavaScript called them, away
from the JavaScript thread: each runs up to its first suspension before the
next one starts. So `start(); stop(); start()` without `await` reaches the
module in that order, and a member that works for long before it first
suspends holds back the calls behind it; move that work off with
`withContext(Dispatchers.IO)` in Kotlin or a detached `Task` in Swift. The
order holds on Android and on iOS and tvOS 26. On iOS and tvOS 18 to 25 the
members also start in order, and their code that no actor owns runs one piece
at a time. Before 18, Swift cannot order tasks and members start as they
come. A Rust module runs its async members on a thread pool, in no order.

Ask for an Android permission with `Crosstive.requestPermissions`: a call made
while the prompt is open returns the answer to that one.
`Crosstive.permissionAccess` tells what the user said without asking, also after
a second refusal, which Android reports like a permission nobody asked for.

A member that asks for a permission, or tells it, returns an enumeration, never a
`bool`. Every module uses the same words: `Granted`, `Denied`, `NotAsked`, and
`Limited` for a part of the data. A word only one platform has, such as
`Provisional`, comes on top. Declare only the words the member can return.

Send the events of a thin module with the runtime's `Broadcast`, in Swift and in
Kotlin. A member that reports progress awaits `delivered()` before it returns or
throws; without it the last event can reach JavaScript after the result.

`specs/module-spec/fixtures/echo` (thick) and `fixtures/host` (thin) are
complete examples of each kind.

### What A View Needs

A thin module that declares a view with `#[crosstive::view]`
([spec syntax](../../specs/module-spec/CONVENTION.md#views)) provides one
class per view, named after it. The generated glue creates it when the
component appears and calls it on the main thread.

| Where               | What the glue creates                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| `ios/<View>.swift`  | `final class <View>: UIView, <View>Spec`, created with `init()`                                |
| `android/<View>.kt` | `class <View>(context: Context) : <an android.view.View>, <View>Spec`, in the module's package |
| `web/index.ts`      | `export const <View>: WebView<<Props>, <View>Events, <View>Handle>`, a React component         |

`<View>Spec` asks for three things:

- `update(props)` shows the props record. It runs right after the view is
  created and on every change.
- One method per command.
- `events`, declared as `var events = <View>Events()`. The glue replaces it
  with one that reaches the component, and the view emits with
  `events.<event>(payload)`.

A view that must let go of something, such as a browser, frees it in `deinit`
on iOS, and implements `AutoCloseable` on Android: the runtime calls `close()`
once its component is gone. Leaving the window is not that moment, because a
screen under another one leaves it too and comes back.

The view does not size itself: it fills the component, whose size comes from
`style`. On the web the component gets the props, the handlers as
`on<Event>`, and the `ref` for the commands, and fills its parent.

The component clips the view to its box and to the corners of `borderRadius`,
so a view never clips itself to the style. `overflow: 'visible'` in `style`
turns that off.

The module's hand-written `package.json` names the view container, which the
generator writes, in `codegenConfig`; `bun run audit:parity` prints the exact
value:

```json
"codegenConfig": {
  "name": "Crosstive<Name>Spec",
  "type": "all",
  "jsSrcsDir": "src",
  "ios": {
    "modulesProvider": {"Crosstive<Name>": "Crosstive<Name>Provider"},
    "componentProvider": {"Crosstive<Name>View": "Crosstive<Name>ViewComponentView"}
  }
}
```

A module whose trait is empty has no `<Name>Module` class.
`specs/module-spec/fixtures/swatch` is a complete example, and
`apps/example/src/viewFixtures.tsx` checks it on every platform.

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
   [Native Declarations](#native-declarations)). The types are the ones in the
   [Type Mapping](../../specs/module-spec/CONVENTION.md#type-mapping) table;
   use `crosstive::Json` only where the shape of a value belongs to the app
   or to an SDK, such as event parameters, and a record everywhere else.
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

| Field                | Holds                                                                                                                                                | Applied by                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `ios.packages`       | Swift packages the implementation imports: `url`, `version`, `products`                                                                              | `bun run generate`, into `Package.swift` and the podspec                  |
| `ios.urlSchemes`     | Schemes that return to the app; `${Key}` is the text of an `Info.plist` key                                                                          | Every build, into `CFBundleURLTypes`                                      |
| `ios.queriedSchemes` | Schemes of other apps the module opens                                                                                                               | Every build, into `LSApplicationQueriesSchemes`                           |
| `ios.extension`      | An app extension: a name, Swift files of the module, and `Info.plist` entries ([ADR 0030](../decisions/0030-a-module-can-bring-an-app-extension.md)) | Every build, as a target of its own that shares an app group with the app |
| `ios.infoPlist`      | `Info.plist` entries the implementation relies on; a list joins the lists of the app and other modules                                               | Every build; an app that sets another value gets `CONFIG_INVALID`         |
| `android.values`     | Names the app sets in `android.values`; the module's manifest reads `${name}`                                                                        | Every build; without one it fails with `ANDROID_VALUE_MISSING`            |
| `android.buildIds`   | String resources that hold an ID of the build, such as a mapping file's                                                                              | Every Android build, with a new ID in each                                |

`android.mavenRepositories` lists `https://` Maven repositories that hold the
module's dependencies; every build adds them after the app's own. Rules a
shrunk release build needs go in `android/consumer-rules.pro`, which the
generated Gradle file applies. Resources the implementation ships go in
`android/res/`, which the same file adds to the library.

A build ID is 32 lowercase hexadecimal digits, new in every Gradle build of
every variant. The build writes them to
`android/app/build/generated/res/write<Variant>BuildIds/values/build_ids.xml`,
where a tool that uploads the build's symbols reads the ID.

Two installed modules may name the same Swift package, as the Firebase
modules do. Xcode puts a package into the library of every pod that uses it,
which would give the app duplicate symbols, so the app's `Podfile` runs
`bin/link-packages-once.js` of the `crosstive` package before the app links.
`post_install` lists the libraries of the pods that use a package; the script
writes a copy of each into `crosstive-linked-libraries/` of the build
directory, and the app links the copies. Of the object files two libraries
both hold, only the first library by name keeps its copy. The pods' own
libraries are only read, so a build after a module was removed starts from
what Xcode built. A pod built as a static framework, under
`ios.useFrameworks: "static"`, is handled the same way. The script also lists the package's binary frameworks,
which no pod's library can hold, in a file of linker arguments the app's link
reads. It takes them from the build directory, so the framework of a removed
package is linked until the directory is cleaned. Modules that share a
package name the same version of it. For an archive the script also leaves one
signature file of each binary framework, because Xcode writes one beside
every copy and fails on the second.

Under `ios.useFrameworks: "dynamic"` each pod is a dynamic framework that
links its packages itself, so the app links none of them. Xcode builds a
package that two pods use into a dynamic framework of its own and leaves it
out of the app, which then stops when it starts. The `Podfile` therefore runs
`bin/embed-package-frameworks.js` last: it follows what the app's binaries
load and copies and signs the package frameworks among them. It takes them
from `PackageFrameworks/` of the build directory or, in an archive, from
`UninstalledProducts/`.

A scheme may also hold an Xcode build setting, such as
`nidlogin.$(PRODUCT_BUNDLE_IDENTIFIER)`, which Xcode fills in.

A key that `${Key}` names is also one the module requires with
`#[crosstive::requires]`, so the app sets it once.

A build checks each declaration before it writes anything and fails with
`MODULE_INVALID` on one that breaks a rule: a repository that is not plain
`https://` text, an `ios.infoPlist` value with a `null`, a key the app
template fixes (such as `RCTNewArchEnabled`), or two modules that set one key
to different values. An entry with the key of another template entry
replaces it, as the app's own would. A `${Key}` the app has not set as text
fails with `IOS_INFO_PLIST_KEY_MISSING`.

### Starting With The App

A module is created at its first call from JavaScript. One that must run
before that, such as a crash reporter, sets `"startsAtLaunch": true` in
`crosstive-module.json`, next to `status`. The app then creates it on the
main thread when it starts: on iOS in `didFinishLaunching`, before the app's
own hooks and before React starts, and on Android while the process starts,
before `Application.onCreate`. Only a module implemented in Swift and Kotlin
that has at least one member can set it; `bun run generate` refuses it on a
Rust module and on a module that only has views. Keep `init` short:
the app waits for it.

The generated bridge of every such module has `cts_<name>_launch()` in Swift
and `<Name>Bridge.launch()` in Kotlin. A build lists the installed modules
that set the field in the app: `ios/<App>/CrosstiveModules.h`, which
`AppDelegate` calls, and a `<meta-data>` in the Android manifest, which
`Crosstive` reads.

### State From The Start

A push, a call, or a place can start an app on iOS after a restart of the device,
before the user unlocked it once. `UserDefaults` and files read as empty then, and
a module that writes back what it read loses the rest. Keep state that a module
changes or needs right at the start in `EarlyState` from `CrosstiveRuntime`, which
is a file without protection, and nothing private in it. Never delete something
because its record cannot be read.

### A Screen Over The App

On iOS a module presents its screen on `await AppScreen.ready()` from
`CrosstiveRuntime`, and rejects with `busy` when that is `nil`. It waits a moment
for a question of the system or a closing screen to go, so an app may open a
screen right after the user allowed something. Look at the module's own open
screen after it, since two calls can wait at once.

### The App's Audio Session

An iOS app has one `AVAudioSession`, which its modules share. A module that plays
sound with a category of its own calls `AudioUse.sound.begin(_:)` and `end(_:)`
of `CrosstiveRuntime`, and one that listens the same of `AudioUse.microphone`.
While `AudioUse.microphone.isOn`, no other module changes the category, and each
sets the session up again in `AudioUse.microphone.whenEnded`. That runs inside
`end(_:)`, so take a lock or change the session in a `Task`. Audio gives other
apps their sound back only once neither is on. `AudioInterruptions` tells when a
phone call takes the session away, and when the sound may go on.

### Light and Dark on Android

A view that draws its own colors reads them again in `onConfigurationChanged`.
One whose widget takes its theme only when it is made implements
`MadeForAppearance`, and its host makes it again. The runtime calls both also
when the app sets its appearance itself, and when the view comes back on screen.

### App Events

iOS and Android hand some events only to the app: a tap on a notification,
the device's push token, a remote notification, a new intent. The runtime
receives them and a module subscribes
([ADR 0027](../decisions/0027-app-events-reach-modules-through-the-runtime.md)):

- **iOS:** `AppEvents.shared` in `CrosstiveRuntime`. It keeps the newest
  device token and the newest eight taps, such as the one that started the
  app, and gives them to every subscriber that comes later.
  A module limits the interface orientations by setting
  `interfaceOrientationLimit`, then asks the view controllers to update
  their supported orientations. `nil` means what `Info.plist` allows, which
  `declaredInterfaceOrientations` reads; a limit that the screen on top
  allows none of gives way to that. The template's delegates return
  `supportedInterfaceOrientations(for:)`. One module owns the limit.
- **Android:** `Crosstive.onIntent`, for the intent each activity starts with
  and every later one, but not the one an activity had when Android made it
  again. It keeps the newest eight and gives them to every
  listener that comes later. A listener runs on the main thread, also one
  that subscribed from another thread. Services and receivers go in the module's
  `android/AndroidManifest.xml`.
  A notification, a widget, or a shortcut opens the app with `Crosstive.launchIntent()`,
  since the system's own launch intent names an icon that the app may turn off later.
  A module that draws for dark mode asks `Crosstive.isDark(context)`, not the
  resources: the first web view of a process, which an ad also makes, resets the
  appearance that the app set itself there.

A member such as `stop`, and a reload, can overtake an async member that still
begins. A module that has both keeps a `Stops` of the runtime: `stop` and
`javaScriptStopped` call `add()` first, and the async member reads
`CallOrder.current` first and asks `came(after:)` (Kotlin `cameAfter`) once its
work has begun or right before.

A subscriber receives each tap or intent once, and also ones that another
module already saw, so it checks that the tap or intent is its own.

A module never sets a system delegate such as the one of
`UNUserNotificationCenter`, and never replaces a method of the app delegate.
A module that needs another app-level event adds it to the runtime by
decision.

### JavaScript Without A Screen

The system starts a closed app for work in the background, and then nothing has
started JavaScript. A module that hands such work to JavaScript asks the runtime
([ADR 0029](../decisions/0029-javascript-runs-without-a-screen.md)):

- **iOS:** `AppEvents.shared.startJavaScript()`, on the main thread. It returns
  at once.
- **Android:** `Crosstive.withJavaScript { }`. JavaScript and its timers run
  until the block returns.

Keep what JavaScript must get until a listener is there, since the event is what
started JavaScript.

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
