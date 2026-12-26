# Agent Tooling

How the shared instructions reach each AI coding tool, and the workflows those
tools expose. Project rules stay in `AGENTS.md` and `knowledge/internal/`; the
files described here only route to them.

## One Instruction Source

`AGENTS.md` is the root instruction SSOT. Codex and Cursor read it directly;
`CLAUDE.md` and `GEMINI.md` are symlinks to it. Each official module and each
package with its own rules carries an `AGENTS.md` or `CONVENTION.md` that adds
only what is specific to it.

`.claude/commands/`, `.claude/skills/`, `.codex/skills/`, `.cursor/rules/`, and
`.gemini/` are thin discovery adapters for hosts whose formats differ. They
route back to the shared instructions and must not copy project policy. Keep
the canonical `.codex/skills/` bodies agent-neutral: the Claude adapters read
the same text.

`bun run audit:agents` checks that every command and skill is wired for every
agent, that each skill and command appears in the tables below, and that the
[user-facing plugin](#user-facing-plugin) loads in both of its hosts.

## Compiled Context

`knowledge/_agent-context/context.md` compiles `knowledge/internal/`,
`knowledge/external/`, and `knowledge/decisions/` into one reference for
audits and on-demand reading. The same run writes the two files the docs site
serves to agents: `packages/docs/public/llms.txt`, an index of the docs pages,
and `llms-full.txt`, the pages in full with their generated API references and
CLI tables. Those two hold what is current and nothing else: a decision record
keeps the history of commands that are gone, so `llms.txt` links the ADR index
and neither file inlines an ADR.

```bash
cd scripts/agent && bun run compile:ai
```

Run it after editing anything under `knowledge/` or a docs page. The compiled
files are generated: never edit them by hand. The pre-commit hook fails when
the checked-in output is stale.

`knowledge/decisions/` holds ADRs. An ADR records why; when it changes a rule,
the matching `internal/` file changes in the same commit, so the compiled
context stays complete without the ADRs.

## Codex

Codex reads `AGENTS.md` and discovers skills from
`.codex/skills/<name>/SKILL.md`. Ask normally, or name a skill such as
`$verify-all`.

## Claude Code

- Slash commands in `.claude/commands/*.md` load as `/verify-all` and so on.
- `.claude/skills/<name>/SKILL.md` adapts the canonical
  `.codex/skills/<name>/SKILL.md` body and adds only Claude-specific notes.
  When a Codex skill changes, check its adapter.

## Cursor

`.cursor/rules/crosstive-ssot.mdc` is a short always-applied router to
`AGENTS.md`. Keep project rules out of it.

## Gemini

Gemini reads `GEMINI.md`, the symlink to `AGENTS.md`.
`.gemini/styleguide.md` only points to the shared rules.

## Skills and Commands

Minimum set. Each is a thin workflow over rules that live in `knowledge/`.

| Skill                 | Description                                                                      |
| --------------------- | -------------------------------------------------------------------------------- |
| `/verify-all`         | Claude Code command form of `$verify-all`                                        |
| `$verify-all`         | Run the full monorepo health check: build, test, lint, every audit               |
| `$review-self`        | Review and improve the current work until stable                                 |
| `$loop-review`        | Take a change to a pull request ready for Hyo, and stop before merging           |
| `$loop-enhance`       | Build apps as a different developer each round, and fix what goes wrong          |
| `$upgrade-game-model` | After a new model: newer versions, and an audit of all the code until clean      |
| `$ship-release`       | Plan a release, dry-run it, and publish it with the release workflow             |
| `$new-module`         | Scaffold a module, stop for spec approval, then walk the Module Parity Checklist |
| `$generate-doc`       | Write docs pages and release note cards to the docs standard                     |

`$review-self` reviews the whole working tree (staged, unstaged, untracked)
against the request and the conventions, fixes in-scope findings, and stops
after two consecutive clean passes or a named blocker. It grants no commit,
push, PR, merge, or release authority the request did not already give.

`$loop-review` verifies, runs `$review-self`, commits, pushes the task's
branch, and answers reviews until the pull request's exact head is clean. It
never merges or releases; Hyo does.

`$loop-enhance` plays the framework before a release. It edits the working tree
and grants no commit, release, or contract change.

`$upgrade-game-model` reads the whole repository once after a new AI model
ships. It commits on a topic branch and leaves the pull request, contract
changes, and higher minimum versions to Hyo.

`$ship-release` never bumps a version locally and never publishes from a local
terminal; see
[Releases](./06-git-deployment.md#releases). A first publish needs Hyo's
approval.

`$new-module` follows [`04-modules.md`](./04-modules.md). A new module's name
and members are a public contract and go through the Design Gate.

## User-Facing Plugin

`plugins/crosstive/` is a Claude Code and Codex plugin for developers building
apps and modules with crosstive. It is distributed to users, so it is separate
from the repo-local adapters above.

| Plugin skill        | Starts from                           | Covers                                                            |
| ------------------- | ------------------------------------- | ----------------------------------------------------------------- |
| `use-modules`       | `crosstive init --role app`           | Creating an app, adding modules, building, `doctor` findings      |
| `contribute-module` | `crosstive init --role module-author` | Adding or changing an official module in the Crosstive repository |

- **The brief is the rule text.** Each skill runs `crosstive init --role
<role>` and follows what the installed CLI prints, so an agent works under
  the rules of the project's own CLI version. A skill holds the order of work
  and the points where the agent stops for the developer; it does not restate
  the brief. Change a rule in `crates/crosstive-cli/briefs/`.
- **One set of skills, two manifests.** `skills/` is shared;
  `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` describe the
  same plugin and carry the `crosstive` version. The marketplaces that list it are
  `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` at
  the repository root.
- **It leaves the repository.** Keep the wording agent-neutral and link to
  published docs pages, never to a file in this repository.

`crosstive init --role <role>` prints the same brief for an agent that does
not use the plugin. Two more places send an agent to it, and neither restates
its rules:

- **A created app.** `packages/template/app/AGENTS.md`, with a `CLAUDE.md`
  that imports it, tells an agent to run `npx crosstive init --role app`. It
  holds only what is true in every version, since `create` writes it once and
  an upgrade does not replace it.
- **Every docs page.** "Use with AI" under a page's title is a
  request to copy, which names that page, `llms.txt`, and the brief command.
  Its text is `AssistantPrompt` in `packages/docs/src/components/PageActions.tsx`.

When a brief, a plugin skill, or either of these changes, replay it in a
clean project, as
[Human and AI Acceptance](./05-docs-patterns.md#human-and-ai-acceptance)
requires.

## Rules For Agents

- Read `AGENTS.md`, then the knowledge files for the area being changed,
  before editing.
- Look up the current stable version of an external tool before pinning it.
- Do not open a PR, publish, or change a public contract without the
  authorization the relevant rule requires.
- Report unverified checks as `BLOCKED (unverified)`.
- Write everything that stays in the repository in English.
