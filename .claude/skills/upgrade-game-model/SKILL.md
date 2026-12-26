---
name: upgrade-game-model
description: 'Go over all of Crosstive once after a new Claude model ships: check what has a newer version, re-read every crate, package, module, and page with fresh auditors, prove and fix each defect, and repeat until two rounds are clean. Use when the user runs "/upgrade-game-model", when a new model is out, or to go over the whole repository again.'
---

# Upgrade Game Model (Claude Code)

The canonical definition lives in `.codex/skills/upgrade-game-model/SKILL.md`. Read it
and follow every section as written; it is agent-neutral.

## Claude Code Notes

- Read release notes of vendors with `WebSearch` and the `web-fetch` agent.
- Start each round's auditors as background agents in one message. Ask the same
  agent about its finding with `SendMessage`, and start new ones for the next
  round.
- `/verify-all`, `/loop-enhance`, and `/loop-review` cover their parts.
- Run the device steps one at a time; other sessions share the devices.
