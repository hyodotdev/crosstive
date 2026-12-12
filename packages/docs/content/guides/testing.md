---
title: Test a module
description: The checks a module has, from a spec that parses to behavior verified on a device.
---

A module is tested at four levels. Each one catches what the level before it
cannot.

| Level                        | Catches                                                                        | Needs                           |
| ---------------------------- | ------------------------------------------------------------------------------ | ------------------------------- |
| `crosstive generate --check` | A spec that does not parse; bindings that no longer match the spec             | Nothing but the CLI             |
| Unit tests                   | Wrong logic in a Rust implementation                                           | `cargo test`                    |
| Conformance suite            | Behavior that differs between implementations or platforms                     | A simulator, device, or browser |
| `crosstive doctor` in an app | A missing permission, a missing library, a runtime version that does not match | An app that installs the module |

## The spec and the bindings

```bash
bun run crosstive generate --check
```

It writes nothing and exits `1` when a generated file is out of date. Run it
in CI and before every commit: a spec change without its bindings is the
first thing to go wrong.

## Unit tests for Rust

A thick module's implementation is a plain Rust type. Create it with a
`Context` and call it:

```rust
#[test]
fn count_counts_words_characters_and_lines() {
    let module = Implementation::create(&Context::new("unused", "unused"))
        .expect("the module is created");
    let counts = module.count("one two\nthree".into());
    assert_eq!((counts.words, counts.characters, counts.lines), (3, 13, 2));
}
```

`Context::new(data_dir, cache_dir)` takes the two directories the module may
write to. Point them at a temporary directory when the module stores files.

A thin module has no Rust to test. Its Swift, Kotlin, and TypeScript run only
inside an app, so its behavior is verified by the conformance suite.

## Conformance suites

A conformance suite is the module's behavior written as data: calls, their
arguments, and what each returns or throws. `crosstive module new` creates
one in `packages/conformance/suites/`.

```json
{
  "module": "Kv",
  "cases": [
    {
      "name": "remove reports whether a value was removed",
      "steps": [
        { "call": "clear" },
        { "call": "set", "args": ["a", "1"] },
        { "call": "remove", "args": ["a"], "returns": true },
        { "call": "remove", "args": ["a"], "returns": false }
      ]
    }
  ]
}
```

| Step                                               | Passes when                                  |
| -------------------------------------------------- | -------------------------------------------- |
| `{"call", "args"?}`                                | The member returns                           |
| `{"call", "args"?, "returns": pattern}`            | The result matches the pattern               |
| `{"call", "args"?, "throws": {"code", ...fields}}` | It throws an error with that code and fields |
| `{"event", "within": ms, "emits": pattern}`        | A listener receives a matching event in time |

`call` and `event` name the member as TypeScript spells it. A pattern is a
JSON value that must be equal, or one of these:

| Pattern                               | Matches                                   |
| ------------------------------------- | ----------------------------------------- |
| `{"$bytes": "ab01"}`                  | An `ArrayBuffer` with these bytes         |
| `{"$bigint": "18446744073709551615"}` | A `bigint`                                |
| `{"$type": "string"}`                 | Any value of that type                    |
| `{"$unordered": [...]}`               | An array with these elements in any order |
| `{"$oneOf": [...]}`                   | A value that matches any of the patterns  |

Because the suite is data, the same file runs against a Rust implementation
as a `cargo test` and against the built app on iOS, Android, and the web. A
thick module that passes all four behaves the same everywhere.

### Cases that need the device in a state

A case that needs something a test cannot arrange, such as an enrolled
fingerprint, says so:

```json
{
  "name": "authenticate resolves true",
  "needs": ["biometric-match"],
  "steps": []
}
```

A run that cannot arrange it reports the case as **blocked**. Blocked is not
passed: the report lists it, and someone has to run it where it can pass.

### Running a suite

From the root of the repository, or in `apps/example` where noted:

```bash
cargo test -p crosstive-kv --test conformance   # Rust implementation
bun run check:ios <simulator-udid>              # in apps/example
bun run check:android <adb-serial>              # in apps/example
bun run check:web                               # in apps/example
```

`check:web` bundles the example app for the web and runs every case in
headless Chromium through Playwright.

## In an app

Once the example app has the module:

```bash
bun run crosstive modules list --root apps/example
bun run crosstive doctor --root apps/example
```

`modules list` shows what the module declares; `doctor` reports what the app
is missing for it. The [finding IDs](/cli/doctor#finding-ids) say what each
check prevents.
