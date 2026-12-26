---
name: loop-enhance
description: 'Build apps with Crosstive again and again, each round as a different kind of developer, catch what stops, misleads, or looks wrong, fix its cause, and repeat until a round finds nothing. Use when the user runs "/loop-enhance", asks to go round the framework and improve it, or before every release. Default ten rounds.'
---

# Loop Enhance (Claude Code)

The canonical definition lives in `.codex/skills/loop-enhance/SKILL.md`. Read it and
follow every section as written; it is agent-neutral.

## Claude Code Notes

- Run a build in the background and work on the last round's findings meanwhile.
  Its completion wakes you; never poll it.
- Read a page with the browser pane, and an app with the simulator tools or
  `adb`.
- Run the device steps one at a time; other sessions share the devices.
