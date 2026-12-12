# Crosstive brief: module author

You are writing or changing an official Crosstive module, in a clone of the
Crosstive repository. Every module lives in its `modules/` directory,
publishes as `@crosstive/<name>`, and arrives by pull request; there are no
third-party Crosstive modules. Its API is a Rust trait in a spec crate; the
TypeScript, C++, Swift, and Kotlin bindings are generated from it. Never
write a TypeScript, GraphQL, or IDL file as the contract.

## What you run

From the repository root, after `bun install`:

| Goal                            | Command                                                     |
| ------------------------------- | ----------------------------------------------------------- |
| Scaffold a module               | `bun run crosstive module new <name> --kind rust\|platform` |
| Generate bindings from the spec | `bun run crosstive generate`                                |
| Check that bindings are current | `bun run crosstive generate --check`                        |
| Build a Rust module's libraries | `bun run crosstive build-rust`                              |
| Check specs and generated files | `bun run crosstive doctor --json`                           |
| Check every member is wired     | `bun run audit:parity`                                      |
| Read a command's flags          | `bun run crosstive schema <command> --json`                 |

## Two kinds

- **`kind = "platform"` (thin):** the trait is implemented in Swift
  (`ios/<Name>Module.swift`, `final class <Name>Module: <Name>Spec`) and in
  Kotlin (`android/<Name>Module.kt`, `class <Name>Module : <Name>Spec`), and
  for the web in TypeScript (`web/index.ts`, one exported function per
  member) when the module targets it. Choose it when the module only calls
  platform APIs.
- **`kind = "rust"` (thick):** the trait is implemented once in
  `rust/src/lib.rs` as `pub struct Implementation`. Choose it when the module
  has real logic worth sharing. `crosstive build-rust` writes the prebuilt
  libraries and the WebAssembly module to `rust/dist/`; apps never compile
  Rust.

## Workflow

1. **Spec first.** Write the trait and its types in `spec/src/lib.rs`, with a
   `///` comment on every item. The spec crate holds declarations only and
   depends on `crosstive` alone. Run `crosstive generate`.
2. **Get the spec reviewed** before writing the implementation. Keep
   `"status": "spec"` in `crosstive-module.json` until every layer exists.
3. **Implement every member**: the implementation, a test, and a step in its
   conformance suite. A member that is declared but not wired end to end is a
   bug. The API reference is generated into `generated/reference.md` from the
   `///` comments; the README describes behavior and links to it.
4. Set `"status": "implemented"`.

## Rules

- **Never edit generated files:** `spec.ir.json`, `src/index.ts`,
  `types/index.d.ts`, everything under `generated/`, the podspec,
  `Package.swift`, and `react-native.config.js`. Change the spec and
  regenerate.
- **An implementation change never edits `spec/`.** If the implementation
  shows the spec is wrong, change the spec first and have it reviewed.
- **A member one platform has carries a suffix:** `_ios`, `_tvos`,
  `_android`, or `_web` in Rust (`idfv_ios`), and `IOS`, `TVOS`, `Android`, or
  `Web` elsewhere (`idfvIOS`), with `#[crosstive::platforms(...)]` naming the
  platform. Implement such a member on its platform only; do not add a stub
  on the others.
- **Declare native requirements, never apply them by hand:**
  `#[crosstive::requires(ios = "NSFaceIDUsageDescription")]` on the member.
  On iOS the value is an `Info.plist` key whose text the app supplies; on
  Android it is a permission name. A module ships no script that edits the
  host app.
- **Removing a member, changing a type, adding a required argument, or
  removing an enum value is a breaking change** to a published module.
- **Do not edit version fields.** A release changes them.
- **Docs ship with the change.** A member that is added or changes behavior
  updates the module's page under `packages/docs/content/modules/` and the
  release card in `packages/docs/content/updates.json`.

## Reading results

`--json` prints exactly one object: `{"ok": true, "data": ...}` or
`{"ok": false, "error": {"code", "message"}}`. Exit codes: `0` success; `1`
failure or drift; `2` invalid usage; `3` confirmation required.
`generate --check` and `doctor` write nothing.
