---
title: crosstive generate
description: Write every module's TypeScript, C++, Swift, and Kotlin bindings from its Rust spec.
generated: flags generate
---

```bash
bun run crosstive generate
```

Reads the `spec/` crate of every module under the root and writes its
generated files: the TypeScript facade and declarations, the C header, the
C++, Swift, Kotlin, and Rust glue, the build files, the API reference, and a
JSON description of the API that other commands read. It removes generated
files the generator no longer writes.

Every generated file starts with a notice that it is generated. Do not edit
one; change the spec and run the command again.

## What it does not do

- It does not compile the spec. It parses it and reports each problem with
  its file and line (`SPEC_INVALID`). Run `cargo check` to prove every type
  resolves.
- It does not touch the implementation, `package.json`, or the README.

## In CI

```bash
bun run crosstive generate --check
```

Writes nothing and exits `1` when a generated file is out of date.

## Output

```json
{
  "ok": true,
  "data": {
    "modules": ["modules/kv"],
    "changes": []
  }
}
```
