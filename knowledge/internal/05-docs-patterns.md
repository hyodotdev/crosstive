# Documentation Site Patterns

> **Priority: MANDATORY**
> Follow these rules for every user-facing page, README, and release note.

The documentation site lives in `packages/docs` (React + Vite + prerender,
deployed to GitHub Pages on every push to `main`). The writing standard below also applies to
READMEs, knowledge files, and PR text. How a page is added and built is in
[`packages/docs/CONVENTION.md`](../../packages/docs/CONVENTION.md).

## Reader-First Writing Standard

Apply this standard to every user-facing page, guide, API reference, migration
note, example explanation, announcement, and release note:

- Lead with the outcome, then identify who is affected and any required action.
- Use direct, active sentences and scannable headings or bullets. Keep one idea
  per sentence where practical.
- State each fact once. Link to deeper reference material instead of repeating
  the same explanation across sections or pages.
- Omit filler, internal implementation narration, generated-file inventories,
  test-process narration, and details that do not change user behavior.
- Keep necessary compatibility, migration, security, data-safety, and
  platform-specific caveats. Concision must not hide a requirement or risk.
- Prefer concrete behavior and commands over adjectives such as "robust",
  "comprehensive", "seamless", "blazing", or "modern".

Before finishing, read the rendered page as a user. Remove any sentence that
does not clarify what changed, how to use it, who is affected, or what action
is required.

## Human and AI Acceptance

These are completion criteria for a changed guide, example, or agent brief.

- **First-time reader:** walk through the rendered page on desktop and mobile.
  The reader should understand what they get and what to do next before
  reaching an API table. Introduce a term at the step that needs it.
- **Fresh run:** when a guide's commands change, replay them in a clean
  project using only published inputs (or local tarballs before the first
  publish). Record the input revision, commands, observed results, and
  failures.
- **Fresh AI implementation:** when `crosstive init` output or a plugin skill
  changes, replay it with an agent in a clean project. Label an agent
  simulation as a simulation, not a user study.
- **Discovery:** the initial HTTP response of a page contains its text, title,
  description, and canonical URL without JavaScript. Generated `llms.txt`
  references lead to the same current pages.

## Site Sections

The header has one tab per row below, and each tab has its own sidebar. A
page's URL does not name its tab, so a page can move between tabs without
breaking a link.

| Tab                         | Contents                                                                                                                                                                        | Source                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Guides                      | For app developers: creating and running an app, building and `native/`, navigation, other libraries, the web, store builds, upgrading, troubleshooting, how Crosstive works    | Hand-written                                                                            |
| Modules                     | One page per official module                                                                                                                                                    | API reference **generated from the IR**; usage and platform notes hand-written          |
| UI                          | Setup, theme, and styles of `@crosstive/ui`, and one page per component with its example running                                                                                | Props, types, colors, and examples **generated from `packages/ui`**; prose hand-written |
| Contribute                  | For module authors: why Rust is the source, thick and thin modules, the JS boundary and threads; building a thin or thick module, testing, migrating from Expo or Nitro modules | Hand-written                                                                            |
| CLI                         | One page per command                                                                                                                                                            | Flag tables **generated from `crosstive schema`**; prose hand-written                   |
| Updates                     | Release note cards                                                                                                                                                              | Hand-written                                                                            |
| `llms.txt`, `llms-full.txt` | Agent-readable index of the pages, and their full text with the generated sections                                                                                              | Generated by `compile:ai` from the same pages                                           |

Rules:

- **Never hand-write an API reference or a flag table.** Signatures, types,
  fields, enum values, and doc comments come from `spec.ir.json`; flags come
  from the CLI schema. A hand-written copy drifts.
- A page names its generated sections in its front matter (`generated: api kv`,
  `generated: flags build`); the build appends them. `audit:docs` fails when
  a module or a command has no page with its section.
- Hand-written module prose covers what the IR cannot: when to use the module,
  a worked example, and platform differences. A module's `README.md` links to
  its page and to `generated/reference.md`; it does not repeat the API.
- The docs have no version. The site shows what `main` holds.
- `start`, `build`, and `submit` are not crosstive commands. The CLI pages
  say so and show the React Native commands to use instead. `run` is one
  ([ADR 0019](../decisions/0019-swiftpm-and-one-run-command.md)).

## Page Structure

- A page is one Markdown file under `packages/docs/content/` with a `title`
  and a `description`. Its path is its route.
- A feature with several sub-pages gets a directory with an `index` page and
  one file per sub-page. List each page once in `content/nav.json`; the build
  fails on a page the sidebar lacks.
- Repeated structured content (release cards) is data: a JSON file under
  `content/`, rendered by one component in `src/components/`. Do not write
  repeated blocks that differ only in text.
- Every route is prerendered and works without JavaScript. The site has no
  client router and no runtime Markdown parser.
- [`packages/docs/CONVENTION.md`](../../packages/docs/CONVENTION.md) holds the
  front matter keys, the generated section names, and the build layout.

## Code Examples

- An example compiles against the current generated facade. Take snippets from
  `apps/example` or a tested fixture where possible.
- Guard platform-only members by platform so a reader does not call an
  iOS-only member on Android.
- Follow
  [Examples Show Clean Library Usage](./04-modules.md#examples-show-clean-library-usage):
  an example that needs retries or ordering patches signals a library gap.

## Release Notes Pattern

Release notes are cards on the Updates page, newest first. `CHANGELOG.md`
links there instead of duplicating history.

### Docs Ship With The Change

A PR into `main` that changes a published package carries its documentation:
the guides the change affects and the release card for the next version. Write
the card as already published ("fixes", "adds"), with a `Package Releases`
block listing the expected versions and their future release links. When an
unreleased card for the same release exists, update it instead of adding
another.

Outside contributors are not expected to write the card. The maintainer adds it
before merging.

Tests, CI, internal agent rules, and behavior-neutral refactors that publish
nothing need no card. Say so in one line of the PR description.

### Release Note Completeness Gate

Run this gate before opening or updating a PR into `main`, declaring a review
clean, or starting a release.

1. Inspect the complete base-to-head diff plus staged, unstaged, and untracked
   work. A PR title or the latest commit is not the inventory.
2. List every artifact the change will publish, including indirect ones: a
   runtime change republishes prebuilt binaries, and a generator change can
   alter every module's generated output.
3. Compare that list with the card. The card needs the release's version and
   every package the release publishes; every user-visible change needs a behavior or
   migration note.
4. Fill gaps in the current PR. Do not defer them to a post-release docs
   commit.
5. Run `bun run audit:docs` and the checks the touched paths require. A green
   audit does not prove coverage; review it.

### Writing Limits

- Lead with the user-visible outcome. Do not restate the title.
- Opening summary: at most two sentences, about 50 words.
- One sentence per bullet, normally 30 words or fewer.
- State each fact once. Describe behavior, compatibility, and required action;
  omit commit mechanics, generated-file lists, test matrices, and release
  automation.
- A package that only picks up a regenerated binding or a dependency bump
  appears only in `Package Releases`.
- Use `Integration notes` only for a required migration or configuration step.
- Prefer concrete verbs: "fixes", "adds", "rejects", "requires", "removes".

### Card Format

- Stable kebab-case `id` ending in the date (`kv-compact-2027-01-15`), and an
  explicit date.
- Sections, in this order, only when they have content:
  1. `Spec <version>` for a module spec format change
  2. `Runtime and CLI`
  3. `Modules`
  4. `Integration notes`
  5. The `Package Releases` block
- One list item per package: the package and version once, then one inline
  change or a nested list. No heading per platform.
- Every item in `Package Releases` links to its release.

Cards are entries of `packages/docs/content/updates.json`; the fields are in
[`packages/docs/CONVENTION.md`](../../packages/docs/CONVENTION.md#release-cards).
A release link is derived from the package name and version, so a card written
ahead of its release already points at the tag the release workflow creates
([tag formats](./06-git-deployment.md#release-tags)).
