---
name: review-self
description: Independently review and simplify the agent's current implementation, working-tree changes, or pull request; enforce KISS and repository SSOT rules, fix actionable in-scope gaps, rerun relevant verification, and recheck at the user-requested interval (five minutes by default) until stable or genuinely blocked. Use when the user says "review-self", asks the agent to review the current changes, requests a self-review loop, or wants current work monitored for new issues after implementation.
---

# Review Self

Review the current work immediately, fix validated gaps, and use confirmation
rounds at the user's requested interval, or five minutes by default, until the
result is stable.

## Preserve Authority And Scope

- Invocation authorizes inspecting the current work, making local in-scope
  fixes, and running verification. Nothing more.
- Do not commit, push, create or edit a PR, post comments, merge, deploy,
  release, or change live external state unless the user already authorized
  that action.
- Keep fixes tied to the original goal. Do not turn self-review into a broad
  audit, speculative refactor, or dependency upgrade.
- Preserve pre-existing user changes. Record the initial working-tree state
  and never sweep-stage or discard files outside the current fix batch.
- A fix that changes a public contract goes through the Public Contract Design
  Gate in `knowledge/internal/02-architecture.md`. Stop and ask.

## Establish The Review Target

1. Reconstruct the requested outcome and its acceptance criteria from the
   conversation and the repository.
2. Use an explicitly supplied PR, branch, commit range, or path. Otherwise
   review the current branch plus its staged, unstaged, and untracked changes.
3. Read `AGENTS.md` and every knowledge or convention file that applies to the
   changed paths before editing them.
4. Stop with a short report when there is no reviewable diff.

## Run One Review Round

1. Resnapshot the target from disk: the full diff, staged and unstaged
   overlays, and untracked files. Do not trust a previous round's snapshot.
2. Review for evidence-backed, actionable gaps:
   - requirement completeness and end-to-end wiring, including the Module
     Parity Checklist in `knowledge/internal/04-modules.md`;
   - correctness, error paths, edge cases, concurrency, and data safety;
   - public contracts, naming, generated-file rules, and version fields left
     untouched;
   - missing tests, documentation, and release-note updates the change needs;
   - the KISS and SSOT rules and "Clean Up Once It Works" in
     `knowledge/internal/03-coding-style.md`, including any `as any`.
3. Validate each finding against the current code. Reject pure taste and
   unrelated feature work. A code smell is not taste: fix it.
4. Fix validated findings in one coherent batch. Regenerate generated files
   only through `bun run generate`.
5. Reread the diff, then run the checks the touched paths need, or
   `$verify-all` for a cross-cutting change, plus `git diff --check`.

## Recheck At The Requested Interval

- Run the first round immediately. If the user asked for one pass, stop there.
- Schedule the next round with the host's real wake-up mechanism at the
  user's interval, or 300 seconds by default. Keep at most one outstanding
  wake-up per target, and keep loop state out of tracked files.
- A round is clean when it has no actionable findings, every requested check
  passes, and the final diff was reread. Finish after two consecutive clean
  rounds; reset the count when anything material changes.
- With no wake-up mechanism, finish the current round and say that re-entry
  could not be scheduled. Never emulate the loop with `sleep`, `while true`,
  or an abandoned background process.

## Stop Safely

Stop and report the exact state when two clean rounds establish stability, the
user redirects the task, a finding needs authority or a decision that is not
available, the same finding survives two fix attempts, or the same tool or
environment failure blocks three rounds. Do not call a blocked result clean.

## Communicate Each Round

State the target and scope at startup. Report findings, fixes, and validation
failures as they happen. On stop, summarize findings fixed, files changed,
checks run with results, and any unresolved blocker.
