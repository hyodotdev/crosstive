---
name: loop-review
description: "Take one Crosstive change to a pull request that is ready for Hyo: verify it, stabilize it with review-self, commit and push, bring the pull request's exact head to a clean review and check state, and stop before merging."
---

# Loop Review

Own one Crosstive change from a verified working tree to a pull request Hyo
can review and merge. The rules live in `knowledge/internal/`; this skill
holds only the order of work and the points where it stops.

## Load The Rules

Read these before acting:

- `AGENTS.md`
- `.codex/skills/review-self/SKILL.md`
- `.codex/skills/verify-all/SKILL.md`
- `.codex/skills/generate-doc/SKILL.md`
- `knowledge/internal/06-git-deployment.md`
- `knowledge/internal/02-architecture.md#public-contract-design-gate`

Load the conventions of every package and module the diff touches the same
way.

An explicit `$loop-review` invocation, or a request in plain words for this
loop, authorizes the in-scope commits, the push of the task's branch, review
replies, and thread resolution on the task's pull request. It does not
authorize a merge, a release, a push to `main`, a new pull request beyond the
one Hyo asked for, a force-push, or `--no-verify`.

## 1. Find The Pull Request

Follow
`knowledge/internal/06-git-deployment.md#opening-pull-requests`: reuse the
open pull request of the task. Open one only when Hyo asked for it; otherwise
stop and ask. Snapshot `git status --short --branch` and preserve every
change that is not the task's.

## 2. Verify

Run `$verify-all`. Run the example app's checks on every platform the diff
can affect (`apps/example/scripts/run-android.sh`, `run-ios.sh`,
`run-tvos.sh`, and `bun run check:web`) and record each
`passed/total blocked` line. Do not go on while a required check fails. A
check that cannot run is `BLOCKED (unverified)` with the reason, never
passed.

A change to a published package also carries the guides it affects and the
release card for the next version, written with `$generate-doc`.

## 3. Stabilize With Review Self

Run `$review-self` against the whole diff from the merge base with `main` to
the working tree. Fix every validated in-scope finding and rerun the checks it
affects. Continue until two consecutive complete passes are clean. Any
material change to the diff resets the count. Use the product's wake-up
mechanism for a timed recheck; never a shell sleep loop.

## 4. Commit And Push

Commit in the order and format of
`knowledge/internal/06-git-deployment.md#git-commit-message-format`: a spec
change in its own commit before the implementation, one-line messages, only
files the task owns. Push the task's branch. Record the pull request number
and its exact head SHA; a push invalidates earlier clean review coverage.

Update the pull request's description to what the head contains: what
changed, the contracts Hyo has to approve, the check and device results with
numbers, and what is `BLOCKED (unverified)`.

## 5. Review Until The Exact Head Is Clean

For each round:

1. Fetch unresolved review threads, the review decision, the head SHA, and
   the checks GitHub reports for the head.
2. Fix all valid findings in one batch, rerun the checks they affect, then
   push. Reply on the exact thread with what changed, and resolve only
   threads that are fixed or outdated. Explain a finding you decline; leave
   that thread for Hyo.
3. When no reviewer has posted, run an independent review of the exact head
   yourself, with the code review the product offers or with read-only
   subagents, and treat its findings the same way.

Clean means all of this holds for one head SHA:

- no unresolved actionable review thread;
- an independent review of that head found nothing left to fix;
- every check GitHub reports for the head is successful. The repository runs
  no workflow on a pull request, so the results from step 2, rerun for that
  head, stand in for CI and are written in the description;
- the branch contains `main`, and the pull request is mergeable;
- the worktree is clean and the final diff has been reread.

## 6. Stop Before Merging

Mark the pull request ready for review only when it is clean and holds no
public contract change that still waits for Hyo; a contract change stays a
draft under the Design Gate. Never merge, enable auto-merge, or release.

Report the pull request, the head SHA, the checks and device results, the
review coverage, the contracts waiting for approval, and every
`BLOCKED (unverified)` item.

## Stop Conditions

Stop and report when a required choice lacks authority, the same finding
survives two fix attempts, an access blocker repeats, or the exact head
cannot satisfy the clean gate. Never describe a pending or partly reviewed
pull request as clean.
