---
name: verify-all
description: Run the full crosstive monorepo health check. Use before committing or opening a PR, or when the user asks to verify everything, run all checks, or confirm the repository is healthy.
---

# Verify All (Claude Code)

The canonical definition lives in `.codex/skills/verify-all/SKILL.md`. Read it and
follow every section as written; it is agent-neutral.

## Claude Code Notes

- Run independent checks in parallel where the tools allow it.
- `/verify-all` is the same workflow as a slash command.
