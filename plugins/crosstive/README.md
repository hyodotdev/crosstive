# Crosstive agent plugin

A Claude Code and Codex plugin for developers who build with Crosstive. It is
for apps and modules outside this repository; contributors to the repository
use the adapters described in
[`knowledge/internal/10-agent-tooling.md`](../../knowledge/internal/10-agent-tooling.md).

| Skill               | Use                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------- |
| `use-modules`       | Create an app, add modules, build and run it, fix `doctor` findings, call a module      |
| `contribute-module` | Add or change an official module in the Crosstive repository, from spec to pull request |

Each skill starts by running `crosstive init --role <role>` and follows the
brief the installed CLI prints, so the rules an agent works under match the
CLI version of the project. The skills hold the order of work and the
stopping points; they do not restate the brief.

## Install

Claude Code:

```text
/plugin marketplace add hyodotdev/crosstive
/plugin install crosstive@crosstive
```

Codex:

```bash
codex plugin marketplace add hyodotdev/crosstive
codex plugin add crosstive@crosstive
```

An agent without plugin support gets the same brief from
`npx crosstive init --role app` or `--role module-author`.

## Layout

| Path                         | Holds                            |
| ---------------------------- | -------------------------------- |
| `.claude-plugin/plugin.json` | Claude Code manifest             |
| `.codex-plugin/plugin.json`  | Codex manifest                   |
| `skills/<name>/SKILL.md`     | The skills, shared by both hosts |

The marketplaces that list the plugin are at the repository root:
`.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json`.

`bun run audit:agents` checks that the two manifests agree, that every skill
names a role the CLI has, and that both marketplaces list the plugin.

**Owner:** `plugins/crosstive`. **Status:** available from this
repository.
