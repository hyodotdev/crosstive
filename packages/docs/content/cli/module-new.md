---
title: crosstive module new
description: Scaffold a module with one working member wired through every layer.
generated: flags module new
---

```bash
bun run crosstive module new secure-store --kind platform
```

Writes `modules/secure-store/` with one member, `greet`, that already works
end to end, then runs the generator so the bindings exist:

- `spec/`: the spec crate.
- The implementation: `rust/` with a test for `--kind rust`, or `ios/`,
  `android/`, and `web/` for `--kind platform`.
- `package.json`, `README.md`, `AGENTS.md`, and `crosstive-module.json` with
  `"status": "spec"`.
- `packages/conformance/suites/secure-store.json`: the module's behavior
  as data.

Run it at the root of the Crosstive repository: every module lives there
and arrives by pull request.

Follow [Write a thin module](/guides/thin-module) or
[Write a thick module](/guides/thick-module) from here.

## What it does not do

- It does not build the module, add it to an app, or publish it.
- It does not replace anything. When the module directory or one of its files
  exists, it fails with `MODULE_EXISTS`.

## Output

`--json` returns the module directory and every file written.
