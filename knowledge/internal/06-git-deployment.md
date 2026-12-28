# Git Conventions & Deployment

> **Priority: MANDATORY**
> Follow these conventions for all commits, checks, and releases.

## Public GitHub Communication

### Language

Crosstive is a public open-source project. Everything left in the repository
or on GitHub is **English**, whatever language a maintainer conversation uses:

- code, comments, docs, READMEs, and knowledge files
- issue and pull request titles, bodies, and comments; review replies
- commit messages, changelogs, release notes, and GitHub Release text

Code identifiers, logs, and directly quoted reporter text may stay in their
original form. Before any GitHub write through the CLI, API, browser, or
automation, read the full title and body and confirm the prose is English.

### Style

Write like a maintainer explaining the change to a colleague, not like a
report.

- **Lead with the point.** The first sentence says what changed and why it
  matters. No "This PR introduces...".
- **Short sentences, ordinary words.** "Broken", not "exhibits a defect".
- **Length is a budget.** A PR body is a few short paragraphs: ten lines is
  normal, thirty is the ceiling. A review reply is one to three sentences.
  A Design Gate PR is the exception; it carries the sections the gate requires.
- **Group, do not enumerate.** Nine findings of one shape are one paragraph.
- **Link, do not narrate.** An issue number, commit hash, or file path points
  at the full story.
- **Say what a reviewer needs:** what broke, what changed, how it was verified.
  Skip the investigation narrative.
- **Reply to review comments like a person.** Outcome first (fixed, already
  handled, or disagreed), then the reason in a sentence. Write commit hashes
  bare so GitHub links them.

## Opening Pull Requests

This section binds AI agents and maintainer sessions. Human contributors are
welcome to open pull requests; see `CONTRIBUTING.md`.

Open a new pull request only when Hyo explicitly requests that PR. Permission
to create one PR is not permission to create follow-up PRs. "Continue",
"finish the remaining work", "merge", and "release" do not authorize new PRs.

- Keep one PR for the authorized task. Put small fixes discovered during the
  task into that PR. Never split them into side PRs for convenience.
- Check existing PRs before starting a branch and reuse the relevant one.
  Leave unrelated PRs alone.
- A public contract change is a **draft** PR that follows the
  [Public Contract Design Gate](./02-architecture.md#public-contract-design-gate).
- If a new PR is needed after the task's PR merged, prepare the fix and
  checks, then ask before opening it.

## Git Commit Message Format

### Rules

- Format: `tag(scope): summary`. The scope is optional.
- Everything after the tag is lowercase. No trailing period.
- Imperative mood ("add", not "added").
- Aim for about 50 characters in the subject and stay within 72.

```text
feat(codegen): add kotlin plugin
fix(runtime): catch panic at the ffi boundary
docs(kv): describe compact report fields
chore: pin bun in package.json
```

Without a tag, the first letter is uppercase: `Add kotlin plugin`.

### Scope Reference

| Scope         | Path                                            |
| ------------- | ----------------------------------------------- |
| `spec`        | `specs/module-spec`                             |
| `crate`       | `crates/crosstive` (public crate)               |
| `macros`      | `crates/crosstive-macros`                       |
| `ir`          | `crates/crosstive-ir`                           |
| `codegen`     | `crates/crosstive-codegen`                      |
| `runtime`     | `crates/crosstive-runtime`                      |
| `cli`         | `crates/crosstive-cli`, `packages/cli-binaries` |
| `core`        | `packages/core`                                 |
| `router`      | `packages/router`                               |
| `ui`          | `packages/ui`, `apps/ui`                        |
| `template`    | `packages/template`                             |
| `conformance` | `packages/conformance`                          |
| `docs`        | `packages/docs`, `.github/workflows/docs.yml`   |
| `<module>`    | `modules/<module>` (`kv`, `crypto`, `device`)   |
| `example`     | `apps/example`                                  |
| `plugin`      | `plugins/crosstive`                             |
| `knowledge`   | `knowledge/`, `AGENTS.md`, agent adapters       |
| `ci`          | `.husky/`, check and release scripts            |
| `release`     | Version commits from a release only             |

### Common Tags

| Tag         | Usage                      |
| ----------- | -------------------------- |
| `feat:`     | New feature                |
| `fix:`      | Bug fix                    |
| `docs:`     | Documentation changes      |
| `style:`    | Formatting only            |
| `refactor:` | Behavior-preserving change |
| `test:`     | Adding or updating tests   |
| `chore:`    | Maintenance                |

## Git Hooks

`.husky/pre-commit` runs only the checks the staged paths can affect; the
full set is in [Deployment](#deployment). Never pass `--no-verify`.

| Staged change                                   | Check                                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `package.json` or `bun.lock`                    | Installed Bun equals the `packageManager` pin; a frozen install finds both lockfiles current |
| A directory added, removed, or renamed          | `bun run audit:layout`                                                                       |
| Agent adapters, the plugin, or `AGENTS.md`      | `bun run audit:agents`                                                                       |
| Rust source                                     | `cargo fmt --all --check`                                                                    |
| A spec, a module, or the generator              | `bun run generate:check`, `bun run audit:spec-semver`                                        |
| A module, a conformance suite, or the example   | `bun run audit:parity`                                                                       |
| The example app, the template, or the CLI       | `bun run native:check`                                                                       |
| Docs pages, the CLI, or a module's public face  | The CLI schema snapshot is current; `bun run audit:docs`                                     |
| The version mirror or a manifest with a version | `bun run audit:versions`                                                                     |
| `knowledge/`, docs pages, or what they render   | `compile:ai` output is current and staged                                                    |

A row takes effect when its script exists; `.husky/pre-commit` is the
executable list.

## Deployment

### Workflows and Checks

The repository holds two workflows: `.github/workflows/docs.yml` deploys the
docs site ([Deploying Documentation](#deploying-documentation)), and
`.github/workflows/release.yml` publishes to npm ([Releases](#releases)). It
holds no other CI or release pipeline configuration and no EAS configuration;
`bun run audit:layout` fails when one appears. No workflow runs on a pull
request: the commands below are the checks, run locally, and the release
workflow runs the repository row again before it publishes.

| Checks     | Commands                                                                                                                                                       | Needs                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Repository | Every audit, `bun run lint`, `bun run test`, `generate:check`, `native:check`, the docs build, `compile:ai --check`                                            | Bun, the pinned Rust toolchain       |
| iOS        | `bun run lint:swift`, `bun run test:ios`, `bun run build:rust --platform ios`, `bun run check:ios <udid>` in `apps/example`                                    | macOS, Xcode, a booted simulator     |
| Android    | `bun run lint:kotlin`, `bun run test:android`, `bun run build:rust --platform android --android-abi <abi>`, `bun run check:android <serial>` in `apps/example` | Android SDK and NDK, a device or AVD |

[`.codex/skills/verify-all/SKILL.md`](../../.codex/skills/verify-all/SKILL.md)
is the full ordered list. The device checks run every fixture member and
every conformance suite on a running app; with `CROSSTIVE_REPORT_DIR` set,
each writes its conformance report there.

### Releases

Merging publishes nothing. A release is the steps below, started from a clean
checkout of `main`; the GitHub workflow
[`release.yml`](../../.github/workflows/release.yml) does the building and the
publishing ([ADR 0023](../decisions/0023-release-workflow.md)).
A release is one of two kinds:

- **A whole release** publishes everything at one version
  ([ADR 0016](../decisions/0016-one-release-version.md)): the runtime crates,
  the npm package `crosstive`, the `@crosstive/cli-<os>-<arch>` packages,
  `@crosstive/router`, `@crosstive/ui`, the agent plugin, and every implemented
  module.
- **A release alone** publishes the modules or libraries it names, for the runtime
  that is out ([ADR 0035](../decisions/0035-a-package-is-released-alone.md)).
  Prefer it for a fix inside a module: the packages that did not change stay as
  they are.

Every module and library names the one `crosstive` version it was built for in
its `peerDependencies`, and `@crosstive/ui` names `@crosstive/haptics` the same
way. `scripts/release.mjs` takes these flags:

| Flag     | Value                                                                  |
| -------- | ---------------------------------------------------------------------- |
| `--bump` | A whole release: the bump of the version                               |
| `--only` | A release alone: `audio`, or `audio,ui`. Always the next patch version |
| `--spec` | Bump of the module spec format version                                 |

Both kinds count from the last version in the tree, so no two releases share a
number or a tag. `--only` stops when something the package is built on is not
what the runtime's tag holds: the runtime, the generator, `packages/core`, the
Rust toolchain, or, when a `crosstive-module.json` changed, the CLI. Then release
everything, or fix the module on a branch from that tag, release it from there,
and merge the branch.

A bump is `none` (no release, the default), `current` (publish the version
already in the tree, whole or alone, to finish a release that failed part way), `patch`,
`minor`, `major`, or an exact version above the current one. An exact version
may be a pre-release such as `0.0.1-alpha`; npm gets it under the tag named by
its first word (`alpha`), not `latest`. A module still at its spec is bumped
with the rest but not published.

The steps:

1. `node scripts/release.mjs bump <flags> --plan <file>` writes the versions
   into every file that states one. Then `cargo update --workspace`,
   `bun install`, `bun run generate`, `compile:ai`, and `bun run native` in
   `apps/example` bring the lockfiles and the generated files up to date. The example's native
   projects name the versions of the packages in their runtime ID.
2. The versions are committed with the `release` scope on a `release/<id>`
   branch and pushed. The docs audit fails when no release card covers the new
   version.
3. The workflow runs on that branch as a dry run, which is its default. It
   finds in the tree what the release publishes, and builds only that:
   `gh workflow run release.yml --ref release/<id>`. It runs the checks, packs
   each package of the release, checks each against npm, and keeps the plan and the tarballs
   as the run's `release` artifact. It publishes nothing.
4. The plan's tag is created on that commit and pushed.
5. The workflow runs on the tag with the dry run off:
   `gh workflow run release.yml --ref v<version> -f dry_run=false`. It repeats
   step 3 and publishes **from that commit**, skipping a version npm already
   has, so a failed run is started again the same way. A lookup the registry
   does not answer is made up to five times. The run stops when the tag is not
   the one of the version in the tree.

The workflow calls these commands, which also run on a Mac:

- `bun run build:rust` builds the prebuilt Rust libraries for every platform
  and ABI.
- `node scripts/pack-npm.mjs --out <dir> --plan <file>` packs what the plan
  publishes. For a whole release it builds the CLI for every target in
  `packages/cli-binaries/targets.json`. Like
  `build:rust`, it adds the Rust targets it needs with `rustup`. A Linux target built on another system needs
  `cargo-zigbuild`; a Windows target needs `cargo-xwin`, which downloads
  Microsoft's CRT and Windows SDK, under Microsoft's license, on its first
  build (`XWIN_CACHE_DIR` picks where it keeps them). Each package gets
  the repository's `LICENSE`, and each that holds a binary gets
  `THIRD_PARTY_NOTICES.md` for the crates compiled into it. Packing fails
  when a file names the home directory of the machine that built it.
- `node scripts/release.mjs publish --plan <file> --tarballs <dir>` publishes
  what the plan lists. With `--dry-run` it checks each package against its
  registry and uploads nothing.

Publish order: runtime crates, when any is publishable → modules → CLI
binaries → `crosstive`. A later
package never publishes before the one it depends on, and `crosstive`, the
package a user installs first, goes last. npm scans an upload for minutes
before it serves it, so the script uploads `crosstive` only once npm serves
every package before it.

After a release, the `release/<id>` branch is merged into `main` through a
pull request so `main` carries the published versions.

| Registry | Artifacts                                                        |
| -------- | ---------------------------------------------------------------- |
| npm      | `crosstive`, `@crosstive/cli-<os>-<arch>`, `@crosstive/<module>` |

No crate goes to crates.io. Every official module lives in this repository
and depends on `crosstive`, `crosstive-macros`, and `crosstive-runtime` by
path, and the CLI ships as npm binary packages. A crate goes to crates.io
only when its manifest sets `publish = true`; setting it on those three
crates puts them in the next release's plan, and the release then needs
`CARGO_REGISTRY_TOKEN`. Nothing
goes to CocoaPods trunk or Maven Central: React Native autolinking reads a
module's native code from its npm package
([ADR 0009](../decisions/0009-react-native-packaging.md)).

#### Trusted Publishing

No npm token exists. Each package on npm names `release.yml` in
`hyodotdev/crosstive` as its trusted publisher, and npm accepts the identity
GitHub gives that run. Renaming the workflow file breaks every package. A
release from a public repository also carries an npm provenance statement.

npm takes a trusted publisher only for a package it already has, so the first
version of a new package is published from a machine where Hyo is signed in to
npm, with `scripts/release.mjs publish` and the tarballs of the dry run. Then
Hyo, who confirms it with a second factor, runs once:

```bash
npm trust github @crosstive/<name> --file release.yml --repo hyodotdev/crosstive --allow-publish
```

Outside a release, the only release commands are
`node scripts/release.mjs plan`, which writes nothing, a dry run of the
workflow, and the commands above up to `publish --dry-run` on a throwaway copy
of the tree. Never run `npm publish`,
`cargo publish`, `pod trunk push`, or a Maven publish by hand.

The first real publish of a new package needs Hyo's approval; until then it
is verified as a dry run.

### Release Tags

One tag per release, `v<version>` (`v0.1.0`), created in step 4 and naming
every package the release publishes. A module's generated podspec and the
runtime's podspec name it as their source, and a release card links to
`releases/tag/v<version>`. `releaseTag` in `packages/docs/lib/content.mjs` is
the one place the tag is spelled for the docs.

### Secrets

A release needs no stored secret: npm trusts the workflow
([Trusted Publishing](#trusted-publishing)). Only a release with a crate
([Releases](#releases)) would need one, `CARGO_REGISTRY_TOKEN`. The repository
documents variable **names** only. Never commit a value, print one in a log, or
copy one into a local file. An agent that cannot run a step for lack of a
token lists the variable names the step needs, hands the list to Hyo, and
reports the step as `BLOCKED (unverified)`.

### Deploying Documentation

`.github/workflows/docs.yml` builds `packages/docs` with
`bun run docs:build`, after building `apps/example` for the playground, `apps/ui`
for the component pictures, and the Storybook of `packages/ui`, and deploys `packages/docs/dist/client` to GitHub Pages
on every push to `main`, including release cards that precede package
publication. Run it by hand from the Actions tab to redeploy. A docs deploy
publishes no package. [ADR 0013](../decisions/0013-docs-on-github-pages.md)
records why.

- The site is served at `https://crosstive.hyo.dev`
  (`packages/docs/site.json`), a custom domain set in the repository's Pages
  settings, with a `CNAME` record pointing at `hyodotdev.github.io`.
- `docs.yml` does nothing but the docs. Keep checks and releases out of it.
- Pin each action to a full commit SHA with its release tag in a comment, and
  look up the current release before changing one.

## Version File Management

**Only a release changes a version.** Feature work must not change package
version fields, `crosstive-versions.json`, or generated version metadata. There
is no feature-PR exception. `scripts/release.mjs bump`, step 1 of a release,
is the only writer.

`crosstive-versions.json` mirrors exactly two versions:

| Key         | Meaning                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `spec`      | Module spec format version                                                                       |
| `crosstive` | The version of the runtime, the CLI, and the plugin, which every module and library is built for |

Never add a per-package key: a package released alone states its version in its
`package.json`. The docs site has no version.

`bun run audit:versions` checks that each manifest carries its key's version.
`MIRRORED` in `scripts/audit-versions.mjs` lists the manifests under
`crosstive`: the six crates, `packages/core` and its podspec, and the two manifests of
`plugins/crosstive`. The audit also checks that every module, `packages/router`, and
`packages/ui` is at that version or a later patch of it, names it as its `crosstive`
peer dependency, and names another Crosstive package at the version in the tree.

The `@crosstive/cli-<os>-<arch>` packages have no checked-in manifest:
`scripts/pack-npm.mjs` writes each at the `crosstive` version, and the same
script's audit fails when `optionalDependencies` in
`packages/core/package.json` names another version.

`examples-versions.jsonc` is not a version file: it selects whether an example
depends on local source or a published version, and developers may change it
locally.

## Stage Reports

At the end of each stage, stop and report: what was built, the verification
commands and their results, remaining risks, and the decisions Hyo owns for
the next stage. A check that did not run is `BLOCKED (unverified)`, never
passed.
