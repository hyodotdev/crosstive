---
name: contribute-module
description: Add or change an official Crosstive module in a clone of the Crosstive repository, from its Rust spec to its pull request. Use when the user asks to add a Crosstive module, add a member to one, implement a spec in Swift and Kotlin or in Rust, or bring a module over from Expo Modules or Nitro.
---

# Contribute a Crosstive module

Every Crosstive module lives in the `modules/` directory of
<https://github.com/hyodotdev/crosstive>, publishes as `@crosstive/<name>`,
and arrives by pull request. There are no third-party Crosstive modules, so
never scaffold one inside an app or publish one under another name. If the
user is in an app, suggest an issue or a pull request in that repository
instead.

## 1. Work in a clone of the repository

Read its `CONTRIBUTING.md` and the agent instructions at its root, then the
brief:

```bash
bun install
bun run crosstive init --role module-author
```

Pick the module from the planned catalog in `modules/README.md`, or open an
issue first for one that is not listed.

## 2. Choose the kind with the developer

A thin module (`--kind platform`) needs Rust only to run the generator and
suits a module that only calls platform APIs. A thick module (`--kind rust`)
implements the logic once and needs Rust and the mobile targets to build.
<https://crosstive.hyo.dev/concepts/thick-and-thin-modules> explains the
choice. Do not pick for the developer when both fit.

## 3. Spec, then implementation

1. Scaffold with `bun run crosstive module new <name> --kind <kind>` at the
   repository root.
2. Write the trait and its types in `spec/src/lib.rs`, with a `///` comment
   on every item, and run `bun run generate`.
3. Stop for review: the spec is opened as a draft pull request and approved
   before any implementation.
4. After approval, implement every member, following
   <https://crosstive.hyo.dev/guides/thin-module> or
   <https://crosstive.hyo.dev/guides/thick-module>.

Never edit a generated file; change the spec and regenerate.

## 4. Verify

```bash
bun run generate:check
bun run audit:parity
```

Then run the module's suite on both platforms from `apps/example`, as
<https://crosstive.hyo.dev/guides/testing> describes. Report a platform you
could not run as not verified. Do not publish; maintainers release.
