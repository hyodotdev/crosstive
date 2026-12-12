# 0015: All modules are official and live in this repository

## Status

Accepted. Decided by Hyo on 2026-12-09.

## Context

React Native apps depend on many community libraries. Each one has its own
maintainer, API style, release pace, and native setup, and many stop being
maintained. Expo answers part of this with config plugins and an open module
ecosystem: anyone can publish a module, and each module ships JavaScript that
edits the app's native projects.

Crosstive's docs and agent tools were written the same way: they told app
developers how to write, pack, and publish their own module.

## Decision

1. **One set of modules.** Every Crosstive module lives in `modules/` of this
   repository and is published as `@crosstive/<name>`. The specs together are
   one integrated API, held to the same naming, error, threading, and
   versioning rules.
2. **Contributions arrive by pull request.** A missing module or member is an
   issue or a pull request here, through the same spec-first workflow
   ([ADR 0006](0006-spec-and-implementation-split.md)) and review as the
   existing modules. The docs and agent tools send app developers here
   instead of helping them write a module of their own.
3. **The tools serve contributors.** `crosstive module new`, `generate`, and
   `build-rust` are documented for work inside this repository. The guide to
   publishing a module from outside it is removed; maintainers release with
   `scripts/release.mjs`.
4. **Native needs stay data.** A module that needs a native setting declares
   it in its spec, reviewed in the same pull request. No module runs code
   against an app's native projects
   ([ADR 0012](0012-prebuild-owns-native-directories.md)).

## Consequences

- One review covers every module, so the API stays consistent and a module
  is maintained as long as the project is.
- The project carries every module's maintenance, and a module waits for
  review instead of being published the same day.
- The planned catalog in `modules/README.md` is the list contributors pick
  from.
- Not decided here: whether `prebuild` and `doctor` should refuse a Crosstive
  module that does not come from this repository. Today they accept any
  package that ships a `spec.ir.json`.

## Alternatives

- **An open ecosystem with config plugins**, as Expo does. More modules
  sooner, but the fragmentation this decision avoids, and plugins run code
  against the native projects.
- **Official modules plus documented third-party authoring.** Keeps the door
  open, but splits the docs and the tools between two audiences and still
  produces modules outside the shared review.
