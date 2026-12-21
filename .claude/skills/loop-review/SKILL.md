---
name: loop-review
description: 'Take one Crosstive change to a pull request that is ready for Hyo: verify it, stabilize it with review-self, commit and push, bring the pull request''s exact head to a clean review and check state, and stop before merging. Use when the user says "loop-review" or asks to get a change reviewed and ready to merge.'
---

# Loop Review (Claude Code)

The canonical definition lives in `.codex/skills/loop-review/SKILL.md`. Read it and
follow every section as written; it is agent-neutral.

## Claude Code Notes

- `/verify-all` runs the health check and `/review-self` the stabilizing
  passes; `review-self` owns its interval loop, so do not start a second one.
- `/code-review` is the independent review of the exact head when no reviewer
  has posted.
- Use `ScheduleWakeup` for a timed recheck, never a shell sleep loop.
- Run the device checks one at a time; other sessions share the devices.
