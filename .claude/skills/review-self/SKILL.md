---
name: review-self
description: Independently review and simplify the agent's current implementation, working-tree changes, or pull request; enforce KISS and repository SSOT rules, fix actionable in-scope gaps, rerun relevant verification, and recheck at the user-requested interval (five minutes by default) until stable or genuinely blocked. Use when the user says "review-self", asks Claude to review its own changes, requests a self-review loop, or wants current work monitored for new issues after implementation.
---

# Review Self (Claude Code)

The canonical definition lives in `.codex/skills/review-self/SKILL.md`. Read it and
follow every section as written; it is agent-neutral.

## Claude Code Notes

- For interval rechecks, use Claude's real wake-up mechanism for the current
  surface. If none is available, complete the current round and report that
  re-entry could not be scheduled.
- Use read-only subagents for independent review lenses on a large or
  cross-cutting diff.
