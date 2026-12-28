# Crosstive Monorepo - Agent Guidelines

Instructions for AI agents working in the crosstive monorepo. Detailed rules
live in `knowledge/internal/`, the Single Source of Truth (SSOT); this file
routes to them. Human contributors start at [CONTRIBUTING.md](CONTRIBUTING.md).

Crosstive is a framework for React Native apps whose mobile and web APIs are
specified in Rust. Rust types and traits are the source; TypeScript, C++,
Swift, Kotlin, and web bindings are generated from them.

## Quick Reference

| Topic                   | File                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Naming Conventions      | [`knowledge/internal/01-naming-conventions.md`](knowledge/internal/01-naming-conventions.md)                                                     |
| Architecture            | [`knowledge/internal/02-architecture.md`](knowledge/internal/02-architecture.md)                                                                 |
| Coding Style            | [`knowledge/internal/03-coding-style.md`](knowledge/internal/03-coding-style.md)                                                                 |
| Modules                 | [`knowledge/internal/04-modules.md`](knowledge/internal/04-modules.md) (run `bun run audit:parity` before commits that touch a module)           |
| Docs Patterns           | [`knowledge/internal/05-docs-patterns.md`](knowledge/internal/05-docs-patterns.md)                                                               |
| Git & Deployment        | [`knowledge/internal/06-git-deployment.md`](knowledge/internal/06-git-deployment.md)                                                             |
| Docs Consistency / SSOT | [`knowledge/internal/07-docs-consistency.md`](knowledge/internal/07-docs-consistency.md) (run `bun run audit:docs` before pushing API doc edits) |
| CLI                     | [`knowledge/internal/08-cli.md`](knowledge/internal/08-cli.md) (`--json` envelope, exit codes, non-interactive behavior, `doctor` findings)      |
| Agent Tooling           | [`knowledge/internal/10-agent-tooling.md`](knowledge/internal/10-agent-tooling.md) (per-tool setup, compiled context, skills and slash commands) |
| Decisions (ADRs)        | [`knowledge/decisions/`](knowledge/decisions/) (why a design was chosen; the rules that follow from it live in `knowledge/internal/`)            |

## Monorepo Structure

```text
crosstive/
├── specs/
│   └── module-spec/       # Spec convention, semver baseline, generator fixtures
├── crates/                # Rust workspace members
│   ├── crosstive/             # Public crate for module authors
│   ├── crosstive-macros/      # #[crosstive::module], #[crosstive::record], ...
│   ├── crosstive-ir/          # Language-neutral IR + JSON snapshots
│   ├── crosstive-codegen/     # Rust source → IR → TS / C++ / Swift / Kotlin
│   ├── crosstive-runtime/     # FFI boundary, errors, async, events, threading
│   └── crosstive-cli/         # CLI implementation
├── packages/
│   ├── core/              # npm `crosstive`: JS, C++, Swift, Kotlin, and web runtimes, CLI launcher
│   ├── cli-binaries/      # Target table of the npm `@crosstive/cli-<os>-<arch>` binary packages
│   ├── router/            # npm `@crosstive/router`: file-based routing on React Navigation
│   ├── ui/                # npm `@crosstive/ui`: components, themes, and compile-time styles
│   ├── template/          # React Native app template embedded in the CLI for create/build
│   ├── conformance/       # Module behavior conformance suite, runner, reports
│   └── docs/              # Documentation site (React/Vite, GitHub Pages)
├── modules/               # Official modules, npm `@crosstive/<name>`
│   └── <name>/            # spec/ rust/ ios/ android/ web/ src/ types/ generated/ crosstive-module.json
├── apps/
│   ├── example/           # Sample apps on every module, and the checks; ios/, android/, tvos/, web/ are build output
│   └── ui/                # The `packages/ui` examples and stories, on a device and in the docs site
├── plugins/
│   └── crosstive/         # Claude Code + Codex plugin for app developers
├── knowledge/             # Shared knowledge base (SSOT)
│   ├── internal/          # Project rules (HIGHEST PRIORITY)
│   ├── external/          # External API reference
│   ├── decisions/         # Architecture decision records
│   └── _agent-context/    # Compiled context (generated)
└── scripts/               # Monorepo-wide automation and audits
```

Of the two workflows in `.github/workflows/`, `docs.yml` deploys the docs site
and `release.yml` publishes to npm; see
[`06-git-deployment.md`](knowledge/internal/06-git-deployment.md#deployment).

[`02-architecture.md`](knowledge/internal/02-architecture.md#build-status)
tracks what exists and what is published.

## Required Pre-Work

**Public API or specification changes require Hyo's review before merge.** That
covers Rust public types, traits, and attributes; CLI commands and flags;
configuration file formats; the shape of generated TypeScript APIs; and package
entry points. Implement them as a draft PR and follow the
[Public Contract Design Gate](knowledge/internal/02-architecture.md#public-contract-design-gate).

**Before writing or editing anything in a crate, package, or module:**

1. Read the relevant files in `knowledge/internal/`. When a spec adds or
   changes a member, follow the
   [Module Parity Checklist](knowledge/internal/04-modules.md#module-parity-checklist)
   so no API is declared without being wired end to end.
2. Read the owner's `CONVENTION.md` or `AGENTS.md` when it exists
   (`specs/module-spec/CONVENTION.md`, `packages/<name>/CONVENTION.md`,
   `modules/<name>/AGENTS.md`).
3. Confirm tool versions against the pins in `rust-toolchain.toml` and the root
   `package.json` `packageManager` field. Look up the current stable version of
   any other tool before pinning it; do not pin from memory.

## Key Rules Summary

### Source of Truth

- **Rust is the spec source.** Never author a GraphQL, TypeScript, or IDL file
  as a contract. TypeScript is always generated.
- **Thick modules** (`kind = "rust"`) implement the trait in Rust. **Thin
  modules** (`kind = "platform"`) define the trait in Rust and implement it in
  Swift and Kotlin, and in TypeScript on the web.
- **Spec first.** A module's spec is its own declarations-only crate,
  `modules/<name>/spec/`. Validate it and get it approved before writing the
  implementation, and never edit it in an implementation commit.
  [Workflow](knowledge/internal/04-modules.md#workflow).
- **One official module set.** Every module lives in `modules/` and arrives
  by pull request; never guide an app developer to write or publish their own
  module. [ADR 0015](knowledge/decisions/0015-one-official-module-set.md).
- **React Native New Architecture only.** No bridge, no custom renderer, no dev
  client, no cloud service. The router, `packages/router`, is file-based
  routing on React Navigation. The web runs the app with
  `react-native-web`, which only the app depends on.
  [Fixed decisions](knowledge/internal/02-architecture.md#fixed-decisions).

### Code and Docs Quality

- **KISS and SSOT** are release criteria; apply
  [the canonical rules](knowledge/internal/03-coding-style.md#kiss-and-ssot-are-release-requirements)
  before implementation and during every review.
- **Examples stay clean**: when an example needs refs, retries, timers, or
  ordering patches to be correct, the library gets the abstraction and the
  example returns to plain usage.
  [Rule](knowledge/internal/04-modules.md#examples-show-clean-library-usage).
- **Clean up once it works**: reread the diff for duplication, redundant
  fallbacks, and stale comments. Never write `as any`.
  [Checklist](knowledge/internal/03-coding-style.md#clean-up-once-it-works).
- **Comments**: one line by default, point first, plain words.
  [Checklist](knowledge/internal/03-coding-style.md#comments).
- **Docs**: lead with the outcome, state each fact once, keep required caveats.
  Apply the
  [Reader-First Writing Standard](knowledge/internal/05-docs-patterns.md#reader-first-writing-standard).
- **Layout**: extend the existing owner instead of adding a parallel root
  directory, per the
  [Directory Ownership Guardrail](knowledge/internal/02-architecture.md#directory-ownership-guardrail);
  run `bun run audit:layout` after adding, moving, or removing directories.

### Docs Ship With The Change

A PR into `main` that changes a published package also updates the guides it
affects and the release card for the next version.
[Rule](knowledge/internal/05-docs-patterns.md#docs-ship-with-the-change).

### Reporting

Stop and report at the end of each stage: what was built, the verification
commands and their results, remaining risks, and the decisions Hyo owns next.
Report a check that could not run as `BLOCKED (unverified)`, never as passed.

### Public GitHub Writing

Everything in the repository and on GitHub (code, comments, docs, commits, PRs,
issues, release notes) is in English. Write like a maintainer explaining the
change to a colleague.
[Language and style rules](knowledge/internal/06-git-deployment.md#public-github-communication).

### Opening Pull Requests

Open a new PR only when Hyo explicitly requests it. Permission for one PR does
not authorize follow-up PRs; keep small fixes in the relevant open PR.
[Canonical rule](knowledge/internal/06-git-deployment.md#opening-pull-requests).

### Platform Member Naming

- **iOS-only members**: `_ios` suffix in Rust, `IOS` suffix in TypeScript,
  Swift, and Kotlin (`idfv_ios` → `idfvIOS`).
- **Android-only members**: `_android` in Rust, `Android` elsewhere.
- **tvOS-only members**: `_tvos` in Rust, `TVOS` elsewhere.
- **Cross-platform members**: no suffix. Fields inside a platform-only type do
  not repeat the suffix.
  [Full rules](knowledge/internal/01-naming-conventions.md).

### Auto-Generated Files (DO NOT EDIT)

Never edit generated files by hand. `bun run generate` at the repository root
regenerates every output. One manifest,
`crates/crosstive-codegen/src/manifest.rs`, owns the path of each. Every
generated file except the JSON snapshot starts with a "Generated by crosstive.
Do not edit. Regenerate with `bun run generate`." header.

In each module directory (`modules/<name>/` and the fixtures under
`specs/module-spec/fixtures/`):

- `spec.ir.json` (IR snapshot)
- `src/index.ts` and `types/index.d.ts` (TypeScript facade and declarations)
- everything under `generated/`: the C header, C++ JSI glue, Rust glue, Swift
  types and bridge, Kotlin types, bridge, and JNI glue, the web glue, CMake
  and Gradle files, and the API reference `reference.md`
- `Crosstive<Name>.podspec`, `Package.swift`, and `react-native.config.js`

Elsewhere:

- `knowledge/_agent-context/context.md`, `packages/docs/public/llms.txt`,
  `packages/docs/public/llms-full.txt` (from `compile:ai`)
- `packages/docs/src/generated/cli.json` (the CLI schema snapshot, from
  `bun run generate`). API reference and flag tables on the docs site are
  built from it and from each module's `generated/reference.md`; a page names
  them in its front matter and never copies them.

A module's `package.json`, its `spec/`, and its implementation (`rust/`,
`ios/`, `android/`) are hand-written.

`bun run generate:check` fails when regenerated output differs from the
committed files.

`crosstive-versions.json` mirrors only `spec` and `crosstive`, the version of
the runtime and the CLI. A module or library released alone is a later patch
that names that runtime. Only a release changes a version; feature work never
edits version fields. See
[Version File Management](knowledge/internal/06-git-deployment.md#version-file-management).

### Commits and Releases

- Commit format: `feat(codegen): add kotlin plugin`, a tag, an optional scope,
  and a lowercase summary. Scopes are in
  [Git Commit Message Format](knowledge/internal/06-git-deployment.md#git-commit-message-format).
- `.github/workflows/docs.yml` and `release.yml` are the only workflows. Do not
  add another workflow, a CI pipeline, or EAS configuration.
- A release is a run of `release.yml` that Hyo approved and a person started;
  merging publishes nothing, and each push to `main` deploys the docs site.
  [Policy](knowledge/internal/06-git-deployment.md#deployment).

## Agent Tooling

Per-tool setup (Codex, Claude Code, Cursor, Gemini), the compiled context, and
the skill and slash-command list are in
[`knowledge/internal/10-agent-tooling.md`](knowledge/internal/10-agent-tooling.md).
After editing `knowledge/`, run `cd scripts/agent && bun run compile:ai`.
