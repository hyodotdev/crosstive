---
title: The crosstive command
description: What each crosstive command does, how to read its output in a script, and what the exit codes mean.
generated: exit-codes, error-codes
---

```bash
npx crosstive <command> [flags]
```

The command ships in the `crosstive` npm package as a
[prebuilt binary](/concepts/prebuilt-binaries), so it runs with no Rust
toolchain.

## Commands

| Command                                         | Does                                                               | Writes files                              |
| ----------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------- |
| [`create <dir>`](/cli/create)                   | Creates a React Native app with the Crosstive runtime              | The new app directory                     |
| [`build <platform>`](/cli/build)                | Builds the app for Android, iOS, Apple TV, or the web              | That platform's native directory          |
| [`run <platform>`](/cli/run)                    | Builds the app and starts it on a simulator, emulator, or device   | `ios/` or `android/`                      |
| [`add <modules...>`](/cli/add)                  | Adds official modules, at the versions for the app's `crosstive`   | `package.json`                            |
| [`updates export <platforms...>`](/cli/updates) | Writes a signed update of the app's JavaScript, for a web host     | `build/updates/`                          |
| [`modules list`](/cli/modules-list)             | Lists the installed modules and what each requires                 | No                                        |
| [`doctor`](/cli/doctor)                         | Checks the tools and the project                                   | No                                        |
| [`module new <name>`](/cli/module-new)          | Scaffolds a module                                                 | `modules/<name>/` and a conformance suite |
| [`generate`](/cli/generate)                     | Writes every module's bindings from its Rust spec                  | Each module's generated files             |
| [`build-rust`](/cli/build-rust)                 | Builds the prebuilt libraries of modules implemented in Rust       | Each module's `rust/dist/`                |
| [`init --role <role>`](/cli/init)               | Prints a brief for an AI coding agent                              | No                                        |
| [`schema [command]`](/cli/schema)               | Prints the JSON Schema of a command's input or of `crosstive.json` | No                                        |

There is no `start` or `submit` command. Start Metro with `npm start`, and
upload a store build with the store's own tools.

`create` and `add` ask npm for versions, and go on without an answer. Others use the
network through the tools they start: `build` and `run` when Xcode's, Gradle's, or
React Native's tools download what they lack, and `build-rust`, which runs
`rustup target add` and `cargo build`.

## Every command

- `--help` lists the command's flags.
- `--json` prints one JSON object instead of text.
- `--root <dir>` names the project directory for commands that read one. The
  default is the current directory.
- No command opens a prompt. A value it needs comes from a flag; an action
  that deletes or replaces your files needs `--yes`.

## Output for scripts and agents

With `--json`, stdout holds exactly one JSON object. Progress and warnings go
to stderr, so the output always parses.

```json
{ "ok": true, "data": { "changes": [] } }
```

```json
{ "ok": false, "error": { "code": "CONFIG_INVALID", "message": "..." } }
```

- **Match on `error.code`**, and on a finding's `id`. Messages are for people
  and may change.
- **`ok` says whether the command ran to the end**, not what it found.
  `doctor` with an error finding and a `--check` that found a difference
  print `ok: true`, report the result in `data`, and exit `1`.

## In CI

Three commands write nothing and fail when something is out of step:

```bash
npx crosstive build ios --check  # ios/ matches crosstive.json; one run per platform
npx crosstive doctor --json      # no error-level finding
npx crosstive generate --check   # in the Crosstive repository: bindings match the specs
```

Pin the `crosstive` version in CI so the checks and their output stay the
same between runs.
