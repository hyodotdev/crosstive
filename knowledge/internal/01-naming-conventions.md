# Crosstive Naming Conventions

> **Priority: MANDATORY**
> These rules apply to every spec, generated binding, package, and file.

A name is written once, in the Rust spec. The generator derives every other
language's spelling from it, so a naming mistake in Rust ships to TypeScript,
Swift, Kotlin, and the docs. New public names go through the
[Public Contract Design Gate](./02-architecture.md#public-contract-design-gate).

## Platform-Specific Members

The suffix on a member tells the generator and the parity audit which platforms
must implement it.

| Member exists on | Rust spec         | TypeScript / Swift / Kotlin | Example                             |
| ---------------- | ----------------- | --------------------------- | ----------------------------------- |
| iOS only         | `_ios` suffix     | `IOS` suffix                | `idfv_ios` → `idfvIOS`              |
| Android only     | `_android` suffix | `Android` suffix            | `sdk_int_android` → `sdkIntAndroid` |
| tvOS only        | `_tvos` suffix    | `TVOS` suffix               | `top_shelf_tvos` → `topShelfTVOS`   |
| Web only         | `_web` suffix     | `Web` suffix                | `user_agent_web` → `userAgentWeb`   |
| Several or all   | no suffix         | no suffix                   | `model` → `model`                   |

```rust
#[crosstive::module(name = "Device", kind = "platform")]
pub trait Device {
    // CORRECT - cross-platform, no suffix
    fn model(&self) -> String;

    // CORRECT - iOS only: attribute and suffix agree
    #[crosstive::platforms(ios)]
    fn idfv_ios(&self) -> Option<String>;

    // INCORRECT - iOS only but no suffix
    #[crosstive::platforms(ios)]
    fn idfv(&self) -> Option<String>;

    // INCORRECT - suffix on a member both platforms implement
    fn model_ios(&self) -> String;
}
```

The platform attribute and the suffix must agree; the generator rejects a
mismatch. The suffixes come from the platform registry,
`crosstive_ir::PLATFORMS`, so a new platform brings its own.

Member and type names in this file illustrate the rules. The real members of
each official module are fixed at the Design Gate.

### Fields Inside Platform-Only Types

A field inside a platform-only type does not repeat the suffix: the type name
already names the platform.

| Location                             | Suffix on the field?  | Example                          |
| ------------------------------------ | --------------------- | -------------------------------- |
| Field of an iOS-only type            | No                    | `vendor_id` in `DeviceInfoIOS`   |
| Field of an Android-only type        | No                    | `sdk_int` in `DeviceInfoAndroid` |
| Platform-only field of a shared type | Yes                   | `idfv_ios` in `DeviceInfo`       |
| Reference to a platform-only type    | Type keeps its suffix | `ios: Option<DeviceInfoIOS>`     |

### Platform-Only Type Names

Type names are spelled the same in every language, so a platform-only type
carries `IOS` or `Android` in Rust too: `DeviceInfoIOS`, `DeviceInfoAndroid`.
Do not stack suffixes (`DeviceInfoIOSAndroid` is wrong); a type both platforms
use has none.

## Case Mapping

| Item                       | Rust spec          | TypeScript   | Swift        | Kotlin       |
| -------------------------- | ------------------ | ------------ | ------------ | ------------ |
| Module                     | `PascalCase` trait | `PascalCase` | `PascalCase` | `PascalCase` |
| Method                     | `snake_case`       | `camelCase`  | `camelCase`  | `camelCase`  |
| Record / enum / error type | `PascalCase`       | `PascalCase` | `PascalCase` | `PascalCase` |
| Record field               | `snake_case`       | `camelCase`  | `camelCase`  | `camelCase`  |
| Event                      | `snake_case`       | `camelCase`  | `camelCase`  | `camelCase`  |

Enum variant spelling per language and the error code values are in
[`specs/module-spec/CONVENTION.md`](../../specs/module-spec/CONVENTION.md#type-mapping).
Do not hand-map a variant in a module.

Keyword collisions (`type`, `default`, `class`, ...) are escaped by each
language plugin. Do not rename a spec member to dodge another language's
keyword.

The parser refuses a member whose name in generated code something else
has: a C symbol of the bridge (`free`; `launch` and `javascript_stopped` in a
Swift and Kotlin module; `init`, `alloc`, `web_done`, and `web_emit` in a Rust
one; `view_attach` and `view_detach` beside views), an event's
`<event>_subscribe`, `<event>_unsubscribe`, or `on_<event>`, the
`javaScriptStopped` method of a module class, or another member that reads
the same in camelCase.

## Modules, Packages, and Crates

| Thing                   | Rule                                        | Example                       |
| ----------------------- | ------------------------------------------- | ----------------------------- |
| Module name in the spec | `PascalCase`, one word where possible       | `Kv`, `Crypto`, `Device`      |
| Module directory        | lowercase module name                       | `modules/kv`                  |
| Module npm package      | `@crosstive/<name>`, kebab-case             | `@crosstive/kv`               |
| Error type              | `<Module>Error`                             | `KvError`                     |
| Framework crates        | `crosstive` or `crosstive-<part>`           | `crosstive-codegen`           |
| npm launcher            | `crosstive`                                 | `npx crosstive create`        |
| CLI binary packages     | `@crosstive/cli-<os>-<arch>`                | `@crosstive/cli-darwin-arm64` |
| CocoaPods               | `Crosstive<Part>`                           | `CrosstiveRuntime`            |
| Module pod, C++ class   | `Crosstive<Module>`                         | `CrosstiveKv`                 |
| C ABI symbol            | `cts_<module>_<member>`, snake_case         | `cts_kv_get`                  |
| Kotlin package          | `io.github.hyodotdev.crosstive.<module>`    | `...crosstive.kv`             |
| Thin implementation     | `<Module>Module`, implements `<Module>Spec` | `DeviceModule`                |
| Thick implementation    | `Implementation` in `rust/src/lib.rs`       |                               |
| App config file         | `crosstive.json`                            |                               |
| Module manifest         | `crosstive-module.json`                     |                               |

Module crate names and the Maven group ID are not decided. The working names
are `crosstive-<name>-spec` for a module's spec crate and `crosstive-<name>`
for a thick module's implementation crate. The group ID uses an
`io.github.hyodotdev` form until a domain is chosen. The `crosstive` and
`@crosstive/*` npm names, `crosstive*` crates, and `Crosstive*` pods were
unclaimed on 2026-12-07; recheck before the first publish.

## Method Prefixes

| Prefix             | When to use                               | Example              |
| ------------------ | ----------------------------------------- | -------------------- |
| none (noun)        | Constant or cheap synchronous property    | `model`              |
| `get`              | Synchronous lookup by argument            | `get`                |
| `set`              | Synchronous write                         | `set`                |
| `fetch`            | Async retrieval from a remote source      | `fetch_profile`      |
| `request`          | User-facing async operation or permission | `request_permission` |
| `is` / `has`       | Boolean checks                            | `is_available`       |
| `show` / `present` | Display platform UI                       | `present_sheet_ios`  |
| `clear` / `remove` | Delete or reset data                      | `clear`              |

A method that waits on I/O, the user, or another thread is `async fn`. A
synchronous method returns on the JS thread and must not block it.

## One Word For One Meaning

A developer who learned one module knows the words of all of them.
`bun run audit:parity` refuses the ones on the right.

### Errors

| Code               | Meaning                                                                                                       | Not                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `Unavailable`      | This device, system version, or browser cannot do it. The framework throws the same code for a missing member | `Unsupported`                              |
| `Busy`             | Not now: the app is not on screen, or another call of the kind is open                                        | `NotVisible`, `NotInFront`, `InBackground` |
| `PermissionDenied` | The user or the system does not let the app do it                                                             | `NotAllowed`, `NotPermitted`               |
| `InvalidInput`     | A value of the call is wrong; its `message` says which one                                                    | `Invalid<Something>`                       |
| `NotFound`         | What the call names is not there                                                                              | `NoSuch<Something>`                        |
| `Unreadable`       | A file is missing, damaged, or of another kind                                                                | `<Something>Unreadable`                    |
| `Network`          | A server or a device could not be reached                                                                     | `Offline`, `Unreachable`                   |
| `NotConfigured`    | `crosstive.json` or the app's setup lacks something                                                           |                                            |
| `NotSignedIn`      | Nobody is signed in                                                                                           | `SignedOut`                                |
| `Cancelled`        | The app stopped it with `cancel`                                                                              | `Canceled`                                 |
| `TimedOut`         | No answer in time                                                                                             | `Timeout`                                  |
| `TooMany`          | A limit on how many                                                                                           | `Full`                                     |
| `TooLarge`         | A limit on the size                                                                                           | `TooLong`, `TooMuch`                       |
| `Failed`           | The system reported something else; its `message` says what                                                   | `Io`, `Other`                              |

Add a code of its own only when an app would react to it differently, such as
`WrongPassword`. The type is `<Module>Error`. An enum that tells why a view or
a watch failed uses the same words.

The user who closes a sheet gave an answer, not an error: return `None`,
`false`, or an empty list.

### Permissions

`permission` tells and `request_permission` asks. Both return
`<Something>Permission`; its words are in
[Modules](./04-modules.md#what-the-implementation-must-provide).

### Time And Size

| Value                               | Unit                                  | Name                                                                      |
| ----------------------------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| A moment                            | Milliseconds since 1970               | Ends in `_at`, or is `at`, `from`, `to`, `until`, `since`, `start`, `end` |
| A length, or a place in a recording | Milliseconds                          | Ends in `_ms`: `duration_ms`, `position_ms`                               |
| A length in whole minutes           | Minutes, where the system counts them | Ends in `_minutes`                                                        |
| A file                              | Bytes                                 | `size`; a limit is `max_bytes`, because `max_size` is in pixels           |
| How far something is                | Bytes, or a part from `0` to `1`      | `bytes` and `total`, or `progress`                                        |

Moments and lengths are what `Date.now()` and `setTimeout` take, so no call
converts them. A value the system does not know is `None`, never `0`.

### Pictures

A field that takes a picture is `image_uri`, and one that takes the name of an
SF Symbol is `symbol_ios`, not `icon`. A field for what the picture is of names
it: `artwork_uri`. A view takes `source`, `poster`, and `placeholder`.

### Booleans

A member that answers a question starts with `is`, `has`, `can`, `did`, or
`supports`: `is_available`. A field is the bare word, `writable` or `loading`,
and takes `is_` only before a noun: `is_directory`.

## Events

Name an event for what happened, in the past tense, without an `on` prefix:
`battery_changed`, not `on_battery_change`. The event's return type is its
payload.

## Acronyms

Acronyms are all caps only as a suffix; at the start or middle of a name use
Pascal case.

```text
CORRECT    idfvIOS, DeviceInfoIOS, JsiRuntime, IrModule, FfiBuffer
INCORRECT  idfvIos, JSIRuntime, IRModule, FFIBuffer
```

## File Naming

| Language        | Rule                                        | Example                       |
| --------------- | ------------------------------------------- | ----------------------------- |
| Rust            | `snake_case.rs`                             | `type_mapping.rs`             |
| TypeScript      | `kebab-case.ts`                             | `module-registry.ts`          |
| Swift           | `PascalCase.swift`, one main type per file  | `DeviceModule.swift`          |
| Kotlin          | `PascalCase.kt`, one main type per file     | `DeviceModule.kt`             |
| C++             | `PascalCase.h` / `.cpp`, matching the class | `CrosstiveKv.cpp`             |
| Audit scripts   | `scripts/audit-<topic>.mjs` + `.test.mjs`   | `audit-repo-layout.mjs`       |
| Knowledge files | `NN-topic.md`                               | `04-modules.md`               |
| ADRs            | `NNNN-kebab-title.md`                       | `0001-spec-source-is-rust.md` |

## CLI and Configuration Names

- Commands and flags are kebab-case: `module new`, `--package-manager`.
- JSON keys in `crosstive.json`, `crosstive-module.json`, and `--json` output
  are camelCase.
- `doctor` finding IDs follow the format in
  [`08-cli.md`](./08-cli.md#doctor-findings).

## URL Anchors and Search IDs

Use kebab-case for docs anchors and search IDs, derived from the TypeScript
name:

```text
Function: compact      -> #compact
Function: idfvIOS      -> #idfv-ios
Type: CompactReport    -> #compact-report
```
