---
name: upgrade-game-model
description: "Go over all of Crosstive once after a new AI model ships: check what has a newer version, re-read every crate, package, module, and page with fresh auditors, prove and fix each defect, and repeat until two rounds are clean. Use when the user runs `/upgrade-game-model` or `$upgrade-game-model`, when a new model is out, or to go over the whole repository again."
---

# Upgrade Game Model

A stronger model finds defects the last one missed. Run this once per new model
over the whole repository, not a diff. The name is shared with Hyo's other
projects; there is no game or model code here to look for.

`$loop-enhance` is the other pass: it plays developers who use Crosstive. This
one reads the code. Finished means fixes that are proven, not a list of ideas.

## Authority

It authorizes edits, tests, docs, and commits on one topic branch. Keep working
through ordinary choices and record them. These wait for Hyo, written up with
the evidence while the rest goes on:

- a public contract change, per the
  [Design Gate](../../../knowledge/internal/02-architecture.md#public-contract-design-gate),
  and a higher minimum iOS, Android, Xcode, or React Native version;
- the pull request, unless the request asks for it, then through `$loop-review`;
- a release, new issues, other people's pull requests, and devices another
  session uses.

## 1. Take Stock

1. Branch from current `main`. Keep changes that are not yours.
2. Read `AGENTS.md`, `knowledge/internal/`, and the `AGENTS.md` or
   `CONVENTION.md` of every package and module.
3. Read the report of the last pass, open issues and pull requests, and the
   failed runs of `docs.yml` and `release.yml`. A macOS job that never got a
   runner is not a defect.
4. Run `$verify-all` and fix what already fails. A check that cannot run here
   is `BLOCKED (unverified)`, not passed.

## 2. Check Versions

Follow [references/upgrade-check.md](references/upgrade-check.md) before the
audit, so the auditors read the upgraded code.

## 3. Audit Every Area

Give one independent read-only auditor each area in
[references/audit-brief.md](references/audit-brief.md), with the brief and the
commit but not your suspicions. Where the host has no subagents, take the areas
one after another. Run one heavy build at a time.

Check every finding against the code yourself. Keep it only with a concrete
input and a wrong result. Drop what another guard prevents, what the docs or an
ADR state as a decision, and matters of taste.

Then compare the platforms of each module, member by member. A bug in one module
is usually a class: look for it in every other module, on iOS, Android, tvOS,
and the web, and fix all of them together.

## 4. Fix

- Write the test first and see it fail on the old code. For code no test
  reaches, record what you ran on a device instead.
- Fix the cause with the smallest change that keeps the public contract. The
  runtime, generator, or module takes the fix; examples stay plain usage.
- Change generated files only through `bun run generate`.
- Update the pages and the release card in the same change.
- When two findings conflict, or a fix fails twice, stop on that item and
  report it.

Improve as well as repair: clearer errors, shorter pages, missing tests, simpler
code, dead files that a search proves unused. Skip what no developer would
notice.

## 5. Repeat Until Clean

After each batch, rerun the checks of the touched paths and audit again with
fresh auditors, since one that saw the first version defends it. Change the angle
each round:

1. each area from the files;
2. the complete diff, only for what it removed, narrowed, or broke;
3. flows across packages: `create` to a release build, a typed call from
   TypeScript to the platform and back, a permission denied and then allowed, a
   reload in the middle of a call, an update over the air, an upgrade from the
   last release;
4. your own claims, each proven again at the last commit;
5. an app outside the workspace with the packed packages, made with
   `.codex/skills/loop-enhance/scripts/new-app.mjs`.

Stop after two full rounds in a row with nothing to fix. Hyo may ask for a number
of rounds and gets at least that many. Never invent findings to fill them.

## 6. Prove It

Run the native and device checks of `$verify-all` for what the diff can affect,
built from the last commit, because an installed app may be older than the code.
Then run one round of `$loop-enhance` for each developer the changes touch.

## 7. Report

Run `$verify-all` once more. Correct this skill where the run showed a wrong or
missing step. Then report in the language of the request: what was fixed, by its
effect on an app; the table of versions; what was checked, with numbers; every
`BLOCKED (unverified)` item; and the proposals that wait for Hyo.
