---
name: ship-release
description: Release crosstive packages with the release workflow. Use when the user asks to release, publish, or ship a version of the runtime, a module, or the CLI.
---

# Ship Release

A release is the steps in
`knowledge/internal/06-git-deployment.md#releases`; the policy is not restated
here. Never bump a version, create a release tag, or publish outside those
steps, and never from a checkout with other work in it.

## 1. Confirm the request

A release needs Hyo's explicit approval for that release; approval to merge is
not approval to release. Confirm what it publishes: the packages that changed, alone,
or everything at one version.

## 2. Plan it locally

```bash
node scripts/release.mjs plan --only <name>,<name>
node scripts/release.mjs plan --bump <bump>
```

Use `--only` for a change inside modules or libraries. When it answers that the
runtime changed too, the release is a whole one.

It writes nothing. It prints the versions, the packages in publish order, and
the tags, or the reason the combination cannot be released. Show Hyo the plan.

## 3. Check the release notes

Run the Release Note Completeness Gate in
`knowledge/internal/05-docs-patterns.md`: the newest card in
`packages/docs/content/updates.json` carries the plan's version and lists
every package of the plan. Fix a gap in a pull request before the release, not after.

## 4. Dry run

Run steps 1 to 3 on a clean copy of `main` with the plan's flags. They bump
the versions, push the `release/<id>` branch, and run `release.yml` on it as a
dry run, which checks and packs every package and uploads nothing. Read the
run's output and its `release` artifact.

## 5. Publish

With Hyo's approval of the dry run, run steps 4 and 5. If the publish fails
part way, start the workflow on the same tag again: versions npm already has
are skipped. A new package needs its first version published by hand and a
trusted publisher set; both are Hyo's, see "Trusted Publishing" there.

## 6. After the release

Report the tags and the published versions, and that the `release/<id>`
branch needs a pull request into `main`. Open that pull request only when Hyo
asks.

A step an agent cannot run is reported as `BLOCKED (unverified)`, with the
command Hyo can run.
