---
name: use-modules
description: Work in a React Native app that uses Crosstive. Use when the project has a crosstive.json or depends on crosstive or an @crosstive module, or when the user asks to create a Crosstive app, add a module, build or run the app, fix a crosstive doctor finding, or call a module from TypeScript.
---

# Use Crosstive modules in an app

Crosstive modules are npm packages whose API is specified in Rust and
generated into TypeScript, C++, Swift, and Kotlin. The app needs the React
Native New Architecture and never needs a Rust toolchain.

## 1. Read the brief of the installed CLI

```bash
npx crosstive init --role app
```

The output is the working agreement for this project: the commands, what
`crosstive.json` controls, how to read `--json` results and exit codes, and
when to stop and ask the developer. It matches the CLI version the project
installs, so follow it over anything remembered. Its stop-and-ask rules are
not optional: never invent an iOS usage description, and never pass `--yes`
without the developer's agreement.

If the project does not depend on `crosstive` yet, start from
<https://crosstive.hyo.dev/getting-started> for a new app or
<https://crosstive.hyo.dev/getting-started/existing-app> for an existing one.

## 2. Read the project's state before changing it

```bash
npx crosstive doctor --json
npx crosstive modules list --json
```

Both write nothing. Act on a finding's `id`, not on its message; each ID is
explained at <https://crosstive.hyo.dev/cli/doctor>.

## 3. Take a module's API from its package

Read `node_modules/<module>/generated/reference.md` or
`node_modules/<module>/types/index.d.ts` before calling a member. Do not guess
a member, an argument, or an error code, and do not edit files inside the
module package.

When no official module has the API the app needs, do not write a Crosstive
module inside the app. Say so, and suggest an issue or a pull request at
<https://github.com/hyodotdev/crosstive>, where every module is maintained.

## 4. Verify

Run `npx crosstive doctor --json` again, then build the app:
`npx crosstive run ios` or `npx crosstive run android` starts it on a
simulator or device, and `npx crosstive build <platform> --check` says
whether a native project is current without writing or compiling anything. An
app whose native projects Crosstive did not create builds with React Native's
own commands. Report a platform you could not build as not verified.

Every page of the documentation is indexed at
<https://crosstive.hyo.dev/llms.txt>.
