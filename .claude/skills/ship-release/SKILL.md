---
name: ship-release
description: Release crosstive packages with the release workflow. Use when the user asks to release, publish, or ship a version of the runtime, a module, or the CLI.
---

# Ship Release (Claude Code)

The canonical definition lives in `.codex/skills/ship-release/SKILL.md`. Read it and
follow every section as written; it is agent-neutral.

## Claude Code Notes

- Run the dry run on a copy of the tree, never in the working checkout: step 1
  rewrites version fields.
