# Crosstive Architecture Principles

> **Priority: MANDATORY**
> Follow these architectural principles in all code.

## Fixed Decisions

These are settled. Changing one needs Hyo's decision and a new ADR.

- The name is `crosstive`; the repository is `hyodotdev/crosstive`.
- Rust types and traits are the spec source. Swift, Kotlin, C++, and TypeScript
  bindings are generated. TypeScript is never the source (no Nitro or Expo
  Modules style TS-first specs), and no GraphQL or IDL file is authored.
- Only thick modules implement logic in Rust. A thin module is a Rust trait
  implemented in Swift and Kotlin, and in TypeScript on the web.
- React Native New Architecture (JSI/TurboModules) only on native hosts. The
  bridge is not supported. On the web, modules are reached through generated
  TypeScript glue and the app renders with `react-native-web`; `crosstive` and
  the modules import nothing from it ([ADR 0017](../decisions/0017-platforms-beyond-mobile-and-web.md)).
- Crosstive builds no renderer, dev client, or cloud service. Its router,
  `@crosstive/router`, is file-based routing on React Navigation and adds no
  navigation runtime of its own
  ([ADR 0020](../decisions/0020-file-based-router.md)).
- The only workflows are `.github/workflows/docs.yml`, which deploys the docs
  site to GitHub Pages ([ADR 0013](../decisions/0013-docs-on-github-pages.md)),
  and `release.yml`, which publishes to npm when started by hand
  ([ADR 0023](../decisions/0023-release-workflow.md)). No other CI or release
  pipeline configuration and no EAS
  ([Deployment](./06-git-deployment.md#deployment)).
- Public API and spec changes need Hyo's approval through the
  [Public Contract Design Gate](#public-contract-design-gate).

## Build Status

The four build stages are done, and the packages are on npm. This document describes
the target design; a section marked **Planned** describes work that has not
landed.

| Stage | Scope                                                                     | Status |
| ----- | ------------------------------------------------------------------------- | ------ |
| 0     | Repository skeleton, knowledge base, `audit:layout`, boundary spike, ADRs | Done   |
| 1     | Macros, IR, code generator, runtime, three modules, parity, conformance   | Done   |
| 2     | CLI and prebuilt binary distribution; CLI-generated example app           | Done   |
| 3     | Docs site, agent tooling, release script and dry run                      | Done   |

What exists:

| Piece                                                                                                  | State                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Macros, IR, generator (TS, C, C++, Rust, Swift, Kotlin, web glue, packaging)                           | Built; golden fixtures `echo` (Rust) and `host` (Swift/Kotlin/TypeScript)                                                                                                                          |
| Runtimes: `crosstive-runtime`, `packages/core` (JS, C++, Swift, Kotlin, web)                           | Built                                                                                                                                                                                              |
| Web platform: WebAssembly builds, web runtime, `build web`                                             | Built; every example check passes in headless Chromium                                                                                                                                             |
| tvOS platform: Apple TV slices, `#if os()` Swift guards, `build tvos` on react-native-tvos             | Built; every example check passes on the Apple TV simulator                                                                                                                                        |
| `generate`, `generate:check`, `build:rust`, `audit:spec-semver`, `audit:versions`                      | Built                                                                                                                                                                                              |
| Modules `kv` and `crypto` (Rust), `device` (Swift and Kotlin)                                          | Implemented                                                                                                                                                                                        |
| `audit:parity`, `packages/conformance`                                                                 | Built; first version                                                                                                                                                                               |
| `apps/example`                                                                                         | A sample app per module and the checks: every suite and both fixtures; `ios/`, `android/`, `tvos/`, `web/` come from `build`                                                                       |
| CLI (`crates/crosstive-cli`), launcher and binary packages (`scripts/pack-npm.mjs`)                    | Built for five targets and published to npm                                                                                                                                                        |
| Native settings in `crosstive.json` (icon, start screen, schemes, entitlements, files, Gradle plugins) | Built and checked on both platforms ([ADR 0014](../decisions/0014-native-settings-in-crosstive-json.md))                                                                                           |
| Router (`packages/router`)                                                                             | Built and checked on an iPhone simulator, an Android phone, and in a browser; [ADR 0020](../decisions/0020-file-based-router.md), [ADR 0024](../decisions/0024-typed-routes-and-rendered-pages.md) |
| Components (`packages/ui`)                                                                             | Built and looked at on an iPad simulator, an Android emulator, and in a browser, in light and dark; not released yet; [ADR 0034](../decisions/0034-a-ui-package.md)                                |
| Docs site (`packages/docs`), `audit:docs`, `compile:ai`                                                | Live at https://crosstive.hyo.dev                                                                                                                                                                  |
| Agent adapters, `plugins/crosstive`, `audit:agents`                                                    | Built; the plugin is not listed in any public marketplace                                                                                                                                          |
| `scripts/release.mjs`, `scripts/pack-npm.mjs`                                                          | Built; every release is made with them. `release.yml`, which runs them, published 0.1.0; the first version of a new package goes out from a Mac                                                    |

## Monorepo Structure

```text
crosstive/
├── Cargo.toml                 # Cargo workspace (crates/*, modules/*/spec, modules/*/rust)
├── rust-toolchain.toml        # Rust pin
├── package.json               # Bun workspace, packageManager pin
├── crosstive-versions.json    # spec version and the runtime's version
├── examples-versions.jsonc    # Example dependency mode: local or published
├── specs/
│   └── module-spec/           # CONVENTION.md, compatibility.json, fixtures/
├── crates/
│   ├── crosstive/             # Public crate for module authors (macro re-exports, runtime types)
│   ├── crosstive-macros/      # #[crosstive::module], #[crosstive::record], ... proc macros
│   ├── crosstive-ir/          # Language-neutral IR types + JSON serialization
│   ├── crosstive-codegen/     # Rust source → IR → TS / C++ (JSI) / Swift / Kotlin plugins
│   ├── crosstive-runtime/     # FFI boundary, errors, async, events, threading
│   └── crosstive-cli/         # CLI implementation
├── packages/
│   ├── core/                  # npm `crosstive`: JS, C++, Swift, and Kotlin runtimes, CLI bin launcher
│   ├── cli-binaries/          # Target table of the npm `@crosstive/cli-<os>-<arch>` binary packages
│   ├── router/                # npm `@crosstive/router`: file-based routing on React Navigation
│   ├── ui/                    # npm `@crosstive/ui`: components, themes, and compile-time styles
│   ├── template/              # React Native app template compiled into the CLI for create/build
│   ├── conformance/           # Module behavior conformance suite, runner, reports
│   └── docs/                  # Documentation site (React + Vite + prerender, GitHub Pages)
├── modules/
│   └── <name>/                # spec/ rust/ ios/ android/ web/ src/ types/ generated/ crosstive-module.json package.json AGENTS.md
├── apps/
│   ├── example/               # Sample apps on every module, and the checks; ios/, android/, tvos/, web/ are build output
│   └── ui/                    # The `packages/ui` examples and stories, on a device and in the docs site
├── plugins/
│   └── crosstive/             # Claude Code / Codex plugin for app developers
├── knowledge/                 # internal/ external/ decisions/ _agent-context/
├── scripts/                   # agent/ (compile:ai), audit-*.mjs, release.mjs, pack-npm.mjs, each with a *.test.mjs
├── .claude/ .codex/ .cursor/ .gemini/   # Thin agent adapters
├── .claude-plugin/ .agents/   # Plugin marketplace manifests that point at plugins/crosstive
├── .github/workflows/         # docs.yml deploys the docs site, release.yml publishes to npm
├── .husky/
└── .vscode/
```

The trees in this file and in `AGENTS.md` list only what exists;
`bun run audit:layout` fails when one names a missing path.

## Ownership Model

The **module spec** is the only contract crosstive governs. A module's spec is
the Rust source under `modules/<name>/spec/`: its `#[crosstive::module]` trait
and the `#[crosstive::record]`, enum, and `#[crosstive::error]` types it uses.
The spec crate holds declarations only and is approved before the
implementation starts
([ADR 0006](../decisions/0006-spec-and-implementation-split.md)).

Everything else **implements or derives from** the spec:

| Artifact                                                    | Relationship to the spec                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| IR snapshot `modules/<name>/spec.ir.json`                   | Derived; committed; input to semver audit and docs         |
| TypeScript types, facade, `.d.ts`                           | Generated                                                  |
| C header of the module's C ABI, C++ JSI glue                | Generated                                                  |
| Rust glue over the trait (thick module)                     | Generated                                                  |
| Swift types, protocols, C ABI bridge                        | Generated                                                  |
| Kotlin types, interfaces, JNI bridge                        | Generated                                                  |
| View container: C++ props, Objective-C++ view (view module) | Generated                                                  |
| Podspec, `Package.swift`, CMake, Gradle, autolinking config | Generated                                                  |
| Rust implementation `modules/<name>/rust/`                  | Hand-written; thick module only; implements the trait      |
| Swift and Kotlin implementation (thin module)               | Hand-written; implements the generated protocol/interface  |
| Swift, Kotlin, and web view classes (view module)           | Hand-written; one per declared view, named after it        |
| TypeScript web implementation `web/index.ts`                | Hand-written; thin module only; checked against the facade |
| Web glue `generated/web/<Module>.ts`                        | Generated                                                  |
| API reference pages                                         | Generated from the IR                                      |

No package may extend the contract locally. A new member starts as a change to
the Rust spec; a TypeScript helper that adds behavior the spec does not declare
is a second contract and is not allowed.

`///` doc comments on spec items are the documentation source: they become
TSDoc, Swift doc comments, KDoc, and the API reference.

`specs/module-spec` owns the rules for writing a spec and the generator's
golden fixtures. `crates/crosstive-ir` owns the IR types.
`packages/conformance` is the behavioral suite for modules, not a second
specification.

`crosstive-versions.json` mirrors two versions: `spec` (the module spec
format) and `crosstive`, the version of the runtime and the CLI, which every
module is built for
([ADR 0016](../decisions/0016-one-release-version.md),
[ADR 0035](../decisions/0035-a-package-is-released-alone.md)).

## Public Contract Design Gate

Hyo reviews and approves every new or changed public contract before it merges:

- Rust public types, traits, and attributes (`#[crosstive::*]`), including the
  set of supported types
- CLI commands, flags, exit codes, and `--json` output shapes
- Configuration file formats (`crosstive.json`, `crosstive-module.json`)
- The shape of generated TypeScript APIs
- Package entry points, defaults, deprecations, and removals

Do not invent a public API to make an implementation or example convenient.

An agent may implement the design first and open it as a draft PR. The PR body
states the problem and evidence, the alternatives considered, exact signatures
and a call example, failure behavior, affected packages, and the compatibility
plan. List additions, changes, and removals against the published contract.

Passing checks or an automated review is not approval. Do not split a change into
helper APIs or call it a refactor to avoid review. An internal refactor or bug
fix that preserves the public contract needs no new review.

Published APIs stay compatible through patch and minor releases.
`audit:spec-semver` compares the current IR with the last stable IR and fails
when a breaking change does not match the version bump.

## Directory Ownership Guardrail

Keep each project surface under its canonical owner:

| Content                                                            | Canonical location |
| ------------------------------------------------------------------ | ------------------ |
| Spec convention, semver baseline, generator fixtures               | `specs/<name>/`    |
| Rust crates: public crate, macros, IR, codegen, runtime, CLI       | `crates/<name>/`   |
| npm packages, native runtimes, router, template, conformance, docs | `packages/<name>/` |
| Official modules                                                   | `modules/<name>/`  |
| Apps built with crosstive                                          | `apps/<name>/`     |
| Agent integrations distributed to users                            | `plugins/<name>/`  |
| Repository knowledge and decision records                          | `knowledge/`       |
| Repository-wide automation and audits                              | `scripts/`         |
| Shared editor settings                                             | `.vscode/`         |

- Never create a root directory that duplicates a child of an existing owner.
  Use `packages/docs/` and `crates/crosstive-cli/`, never root `docs/` or
  `cli/`.
- Before adding a top-level directory, search for an existing owner and extend
  it. Add a new root only when no canonical owner fits, and document that owner
  in this section in the same change.
- A module's Rust code lives in `modules/<name>/spec/` (contract) and
  `modules/<name>/rust/` (thick implementation), not in `crates/`.
  `crates/` holds the framework; `modules/` holds what is built with it.
- Keep shared editor settings in root `.vscode/`.
- Run `bun run audit:layout` after directory changes. Do not weaken the audit
  to permit a duplicate owner.

### Why `apps/` Is Its Own Owner

The example app uses every official module in one app, and it must be the
output of `crosstive create` followed by `crosstive build`. It belongs to no
single package or module, so it cannot live inside one. A native file in
`apps/example` that had to be edited by hand is a CLI defect, not an app fix.

A check of one runtime on its own, such as the wire-format tests in
`packages/core/ios/Tests` and `packages/core/android/src/test`, stays with
that package.

### Specification Distribution Boundary

`specs/` owns contract rules and the fixtures that prove the generator follows
them. It may publish artifacts that let others consume those rules. That is
distribution, not deployment.

Nothing under `specs/` is a hosted runtime. Keep deployment configuration with
the implementation under `packages/` or in `.github/workflows/docs.yml`. A
specification must not read secrets. A deployment manifest under `specs/` is a
layout violation.

## Generation Pipeline

```text
modules/*/spec/*.rs ──(syn parse)──▶ IR (JSON) ──▶ plugins
                                                  ├─ TS: types + module facade + .d.ts
                                                  ├─ C: header of the module's C ABI
                                                  ├─ C++: JSI glue (C++ TurboModule) over the C ABI
                                                  ├─ Rust: C ABI over the trait (thick)
                                                  ├─ Swift: types + protocol + C ABI bridge (thin)
                                                  ├─ Kotlin: types + interface + JNI bridge (thin)
                                                  └─ packaging: podspec, CMake, Gradle, autolinking config
```

- Spec extraction parses source with `syn` and needs no Rust compile, so a
  thin module builds with the generator alone.
- Every plugin implements `Generate`. A plugin for a language developers read
  (TypeScript, Swift, Kotlin) also implements `Language`: `map_type`,
  `escape_keyword`, `field_name`, `generate_record`, `generate_enum`,
  `generate_error`. Packaging plugins are one per platform.
  [`specs/module-spec/CONVENTION.md`](../../specs/module-spec/CONVENTION.md#adding-a-language-or-a-platform)
  documents how to add one.
- One manifest, `crates/crosstive-codegen/src/manifest.rs`, owns the path of
  every generated file. Do not keep a second list anywhere.
- `bun run generate` at the root regenerates everything and removes generated
  files the generator no longer writes. `bun run generate:check` fails on
  drift and runs in pre-commit.
- A spec mistake stops generation with an error that names the file, line,
  and column.

Supported spec types: integers, floats, `bool`, `String`, `Vec<u8>`
(`ArrayBuffer` in JS; a parameter also takes a typed array, a `DataView`, or a
string as its UTF-8 bytes),
`Option`, `Vec`, `HashMap<String, _>`, records, enums with or without data,
errors, events, and `crosstive::Json` for a value whose shape the spec cannot
fix ([JSON Values](../../specs/module-spec/CONVENTION.md#json-values)).

## JS Boundary

- **JavaScript never serializes.** The facade passes plain JS values, and the
  generated C++ reads and writes them through JSI directly. The cost of
  boundary serialization, the burden of distributing binaries, and the barrier
  a Rust-only core puts in front of contributors are the lessons taken from
  Prisma retiring its Rust query engine.
- **One C++ glue layer** attaches to JSI on every platform (C++ TurboModule)
  and calls the module's generated C ABI
  ([ADR 0007](../decisions/0007-module-c-abi-and-platform-plugins.md)).
  - Thick module: C++ → Rust (`extern "C"`).
  - Thin module: C++ → Swift (`@_cdecl`) and C++ → JNI → Kotlin. Rust is not in
    a thin module's call path
    ([ADR 0002](../decisions/0002-thin-module-call-path.md)).
- **Below the C ABI**, numbers, strings, and bytes are plain arguments. Records,
  enums, options, lists, and maps cross as one buffer in an internal binary
  format ([ADR 0008](../decisions/0008-wire-format-below-the-c-abi.md)).
- **Sync** methods return on the JS thread. **`async fn`** returns a Promise.
  **Events** are `on<Name>(listener)` methods that return a `Subscription`.
- **Threading.** A sync member runs on the JS thread. A Rust `async fn` runs
  on a worker of the runtime's thread pool; a Swift one in a `Task`; a Kotlin
  one in a coroutine on the runtime's scope. Results and events return to the
  JS thread through `CallInvoker::invokeAsync`.
- **Reload.** The one instance of a thin module outlives the JavaScript
  runtime. The C++ glue calls its `javaScriptStopped()` once per runtime, when
  the runtime is destroyed or the next one starts, whichever comes first.
  A module's views are forgotten then, and a container still mounted shows
  no view again: it belongs to the earlier JavaScript, whose ids the next
  one reuses. A view's component starts its module while it renders, so the
  containers of the next JavaScript mount after that.
- **Errors** are thrown as a JS `Error` subclass carrying the kebab-case code
  generated from `#[crosstive::error]` and the variant's fields. A Rust panic
  or an exception the spec does not describe is caught at the boundary and
  thrown as a `CrosstiveError` with code `internal`. A member the current
  platform does not implement returns `null`, an event there never fires, and an
  async member rejects with code `unavailable`
  ([ADR 0025](../decisions/0025-missing-members-do-not-throw.md)).
- **App developers install no Rust toolchain.** A thick module ships prebuilt
  in `rust/dist/`: an XCFramework (device and simulator) for iOS and tvOS, a static
  library per ABI for Android, and a `wasm32-wasip1` module for the web.
  `bun run build:rust` builds them.
- **On the web a Rust module runs on the page's one thread.** An async member
  is polled once and cannot wait, a member that sleeps or starts a thread
  fails, and a panic stops that module only. Its files persist in IndexedDB,
  and one tab owns them.
- **Thin modules need no Rust knowledge.** `crosstive module new --kind
platform` scaffolds a short Rust spec; the author fills in the
  trait and implements Swift, Kotlin, and TypeScript for the web. The generator ships as a prebuilt
  binary.

**Planned:** a generated Rust proxy that lets a thick module call a thin
module's Swift and Kotlin implementation.

## React Native Integration

- Each module package is a valid React Native library on its own. The
  generator writes its podspec, `Package.swift`, CMake and Gradle files, and
  `react-native.config.js`, so React Native autolinking installs it with no
  crosstive tooling
  ([ADR 0009](../decisions/0009-react-native-packaging.md)). Crosstive sits on
  top of React Native and does not replace it.
- The Swift and Kotlin runtimes ship inside the `crosstive` npm package and
  are autolinked with it
  ([ADR 0011](../decisions/0011-runtime-and-cli-distribution.md)).
- Every `crosstive build` renders `ios/` and `android/` from `crosstive.json`
  and the template compiled into the CLI, and adds what the installed modules
  declare with `#[crosstive::requires]`: Android permissions and the iOS
  `Info.plist` keys whose text the app supplies. The app's own native code and
  merged files live in its `native/` folder
  ([ADR 0018](../decisions/0018-app-owned-native-folder.md)). Running arbitrary
  JS to patch native projects is out of scope
  ([ADR 0012](../decisions/0012-prebuild-owns-native-directories.md)).

## Dependency Flow

```text
modules/<name>/spec ──▶ crosstive-codegen ──▶ generated TS / C++ / Swift / Kotlin
        │   ▲                  ▲
        │   │             crosstive-ir
        │   └── modules/<name>/rust (thick implementation)
        ▼
crosstive (public crate) ──▶ crosstive-macros, crosstive-runtime

packages/core (JS runtime)             ◀── modules/<name>/src (generated facade)
packages/core (C++, Swift, Kotlin)     ◀── generated glue + module implementations
packages/router ──▶ React Navigation (no crosstive package, no module)
packages/ui ──▶ modules/haptics (no other crosstive package)
apps/ui ◀── packages/ui examples and stories
packages/template ──▶ crosstive-cli (embedded at build time)
apps/example ◀── crosstive build output + every official module
```

Framework crates never depend on a module.
