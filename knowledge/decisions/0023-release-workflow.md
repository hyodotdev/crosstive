# 0023: npm releases run from a GitHub workflow

## Status

Accepted. Approved by Hyo on 2026-12-20.

## Context

`0.0.1`, the first release, was published from Hyo's machine. Each of the 23
packages needed a browser approval, because the npm account asks for a second
factor on every write, and the release depended on the tools of one machine.
[ADR 0013](0013-docs-on-github-pages.md) allowed no workflow besides the docs
deploy.

npm scans an upload for minutes before it serves it. In the first release
`crosstive` was served before one of the modules uploaded ahead of it.

## Decision

1. **`.github/workflows/release.yml` publishes every npm package.** It runs
   the repository checks, builds and packs every package, and publishes with
   `scripts/release.mjs`, the same script a manual release uses. It and
   `docs.yml` are the only workflows; `bun run audit:layout` fails on any
   other.
2. **A release is started by hand.** The workflow has no push, tag, or
   schedule trigger. It is a dry run unless `dry_run` is turned off, and then
   it publishes only from the tag of the version in the tree.
3. **npm trusts the workflow; there is no npm token.** Each package names
   `release.yml` in `hyodotdev/crosstive` as its trusted publisher. npm
   accepts the short-lived identity GitHub gives that run.
4. **The job that can publish builds nothing.** Only it gets
   `id-token: write`, and it uploads the tarballs the other job packed.
5. **`crosstive` waits for its dependencies.** The script uploads it only when
   npm serves every package before it.

## Evidence

- The workflow passes `actionlint`, apart from the runner label `xcode-27`,
  which is newer than `actionlint`'s list; GitHub's runner image list has it.
- `scripts/release.test.mjs` covers the wait and the dry run.
- The commands of the `check` and `pack` jobs pass on clean clones on a Mac,
  and the packing produces all 23 packages.
- All 23 packages have the trusted publisher since 2026-12-20.
- A dry run on GitHub passed on 2026-12-20: the checks in 3 minutes and the
  packages, with every native binary, in 20.
- Not verified: the publish job, which a dry run skips.

## Consequences

- Anyone with write access to the GitHub repository can publish. Grant it as
  carefully as npm access.
- A version is still bumped, reviewed, and tagged before the workflow runs.
- A trusted publisher can be set only on a package npm already has, so the
  first version of a new module is published by hand.
- A release from a public repository carries an npm provenance statement.
- Replaces point 2 of ADR 0013.

## Alternatives

- **An npm token in a repository secret.** It can leak and has to be rotated,
  and npm is restricting tokens that skip the second factor.
- **Publish on a pushed tag.** One step fewer, but a tag pushed by mistake
  would publish, and a version on npm cannot be reused.
- **Staged publishing**, where a person approves each upload on npm. It brings
  back 23 approvals per release.
