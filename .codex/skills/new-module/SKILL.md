---
name: new-module
description: Scaffold a new official crosstive module under modules/. Use when the user asks to add, create, or scaffold a module.
---

# New Module

A module's name, spec members, and generated API shape are a public contract.
The rules are in `knowledge/internal/04-modules.md` (workflow and Module
Parity Checklist), `knowledge/internal/01-naming-conventions.md` (platform
suffixes), and `specs/module-spec/CONVENTION.md` (spec format); this file is
the order of work.

## 1. Agree on the contract

Follow the Public Contract Design Gate in
`knowledge/internal/02-architecture.md`: propose the module's name, its kind
(`rust` or `platform`), and its members, and get Hyo's approval before
scaffolding.

## 2. Scaffold

```bash
cargo run -p crosstive-cli -- module new <name> --kind rust|platform
```

It writes `modules/<name>/` with one member, `greet`, wired through every
layer, the conformance suite, and `"status": "spec"`, then runs the
generator. It replaces nothing: an existing module fails with `MODULE_EXISTS`.
Run `bun run audit:layout` after it.

## 3. Phase 1: the spec

1. Replace `greet` in `modules/<name>/spec/src/lib.rs` with the agreed
   members, each with a `///` comment.
2. Run `bun run generate`, then `bun run generate:check` and
   `bun run audit:spec-semver`.
3. Stop. Show `types/index.d.ts` and `generated/reference.md` and get the spec
   approved. Do not start the implementation before that.

## 4. Phase 2: the implementation

Complete every row of the Module Parity Checklist for every member:

1. The implementation: `rust/` with a unit test per member, or `ios/` and
   `android/`. Never edit `spec/` in this phase.
2. A step for every member in `packages/conformance/suites/<name>.json`.
3. The docs page `packages/docs/content/modules/<name>.md` with
   `generated: api <name>`, listed in `content/nav.json`, and the README that
   links to it.
4. The module in `apps/example`: its dependency, its suite, and a showcase
   screen; then `bun run native:check`.
5. For a Rust module, `bun run build:rust`.
6. Set `"status": "implemented"` in `crosstive-module.json`.

## 5. Verify

```bash
bun run audit:parity
bun run audit:docs
cd scripts/agent && bun run compile:ai
```

Then run the device checks in `$verify-all` on both platforms and report a
platform that could not run as `BLOCKED (unverified)`. A new module also
needs a release card; see `$generate-doc`.
