---
title: Build with an AI assistant
description: Give a coding assistant the brief, the pages, and the checks it needs to change a Crosstive app, and review what it reports.
---

A coding assistant such as Claude Code, Codex, or Cursor can add screens,
modules, and settings to a Crosstive app. A new app tells it where to start,
so open the app in the assistant and describe what you want.

## Start a request

Open **Use with AI** under the title of the page nearest your task,
this one included. Copy the request, paste it into the assistant, and put
what you want on its last line. The request names that page and
[`/llms.txt`](/llms.txt), and tells the assistant to run the app's brief,
make the change, run the checks, and show you their results.

## What the assistant reads

| Source                                                   | Holds                                                           |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| `AGENTS.md` and `CLAUDE.md` in the app                   | The rules of every version, and the command for the brief       |
| [`npx crosstive init --role app`](/cli/init)             | The brief: commands, where each change goes, rules, when to ask |
| [`/llms.txt`](/llms.txt)                                 | Every page of this site, with one line on what it covers        |
| [`/llms-full.txt`](/llms-full.txt)                       | The full text of those pages                                    |
| [`npx crosstive schema config`](/cli/schema)             | Every `crosstive.json` key, with its default                    |
| [`npx crosstive modules list --json`](/cli/modules-list) | What each installed module requires                             |

The brief and `schema` come from the `crosstive` the app installs, so they
describe that version. This site describes the newest one.

[`crosstive create`](/cli/create) writes `AGENTS.md` and `CLAUDE.md`. In an
app it did not create, add the brief yourself:

```bash
npx crosstive init --role app >> AGENTS.md
```

## What it checks

These write nothing, so the assistant can run them at any time:

```bash
npx crosstive doctor --json
npm run typecheck
npx crosstive build ios --check
npx crosstive build android --check
npx crosstive build web --check
```

After a new module or a changed `crosstive.json`, `doctor` and `--check`
report `native/config-drift` until that platform is built again;
`npx crosstive build <platform> --no-compile` writes the project without
compiling it.

`npx crosstive build web` bundles the app for the browser, where the
assistant can open it. A biometric prompt, a link that opens the app, and the
name under the icon show only on a simulator or a device: ask what it ran
there, and try those yourself.

## What stays yours

- **The text of an iOS permission prompt.** A module that needs one stops the
  iOS build until `crosstive.json` has it. The assistant asks you for it; iOS
  shows it to your users and App Review reads it.
- **Identifiers, signing, and store uploads.** The bundle identifier, the
  Android package, the team, and the upload key are yours to set; see
  [Build for the stores](/getting-started/release).
- **Anything that deletes.** `--clean` and writing into a directory that
  holds files need `--yes`, and the assistant asks before it passes it.
- **A module that does not exist.** The assistant does not write one inside
  your app. It tells you, and you can
  [open an issue](https://github.com/hyodotdev/crosstive/issues).

## Claude Code and Codex

The Crosstive plugin adds a `use-modules` skill, which follows the same
brief in a fixed order of work.

Claude Code:

```text
/plugin marketplace add hyodotdev/crosstive
/plugin install crosstive@crosstive
```

Codex:

```bash
codex plugin marketplace add hyodotdev/crosstive
```

```bash
codex plugin add crosstive@crosstive
```

## Working on Crosstive itself

To add or change a module in the Crosstive repository, the brief is
`bun run crosstive init --role module-author`, and the plugin's skill is
`contribute-module`. Start at [Write a thin module](/guides/thin-module).
