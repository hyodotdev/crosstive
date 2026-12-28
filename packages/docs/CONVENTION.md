# Docs Site Conventions

How a page is added, written, and built in `packages/docs`. The writing
standard and the release card rules are in
[`05-docs-patterns.md`](../../knowledge/internal/05-docs-patterns.md); what the
docs audit checks is in
[`07-docs-consistency.md`](../../knowledge/internal/07-docs-consistency.md).

## A page is a Markdown file

`content/<id>.md` is the page at `/<id>`; `index.md` takes its directory's
route (`cli/index.md` is `/cli`).

```md
---
title: crosstive build
description: Build the app for one platform from crosstive.json and the installed modules.
generated: flags build, config
---

The page body, starting at `##` headings.
```

| Front matter  | Use                                                                             |
| ------------- | ------------------------------------------------------------------------------- |
| `title`       | The `<h1>`, the sidebar label, and the `<title>`. Do not repeat it in the body. |
| `description` | One sentence shown under the title, in search results, and in `llms.txt`.       |
| `generated`   | Optional. Sections added to the body, in the order listed, separated by commas. |

No other key is accepted; `lib/content.mjs` rejects one.

To add a page, create the file and list its id once in `content/nav.json`,
under a sidebar group. A group that is only an `index` page has no heading:
its page is the tab's overview. The first group also has no heading: its pages
follow the home page, which the sidebar lists by the group's title. A group's `tab` is the header tab whose sidebar shows
it; tabs appear in the order the file first names them.
The build fails on a page missing from the sidebar and on a sidebar entry
without a page.

## Generated sections

Never write an API reference, a flag table, or a code table by hand. Name the
section in `generated:` instead.

| Section           | Renders                                                             | Source                                                    |
| ----------------- | ------------------------------------------------------------------- | --------------------------------------------------------- |
| `api <module>`    | Where `modules/<module>` works, then its API reference              | `modules/<module>/spec.ir.json`, `generated/reference.md` |
| `ui <component>`  | How to install a component, then its example. Comes before the body | `packages/ui/examples/`, `src/generated/ui.json`          |
| `props <name>`    | The props of a component or a type of `@crosstive/ui`               | `src/generated/ui.json`                                   |
| `colors`          | The colors of the theme                                             | `src/generated/ui.json`                                   |
| `platforms`       | Where every module works                                            | `modules/*/spec.ir.json`                                  |
| `flags <command>` | Usage, arguments, and flags of one command (`flags modules list`)   | `src/generated/cli.json`                                  |
| `config`          | The keys of `crosstive.json`                                        | `src/generated/cli.json`                                  |
| `exit-codes`      | The CLI's exit codes                                                | `src/generated/cli.json`                                  |
| `error-codes`     | The CLI's error codes                                               | `src/generated/cli.json`                                  |
| `findings`        | The finding IDs of `crosstive doctor`                               | `src/generated/cli.json`                                  |

`bun run generate` at the repository root writes the sources:
`reference.md` from each module's spec, `cli.json` from
`crosstive schema --json`, and `ui.json` from the types of `packages/ui`. To
change a table, change the spec's doc comment, the CLI's description, or the
comment in `packages/ui/src`, and regenerate.

`lib/generated.mjs` turns a section into Markdown. The page's HTML,
`llms-full.txt`, and the anchors `audit:docs` checks all come from that
Markdown.

## Writing a page

- Start the body with what the reader gets, then the first command or
  example. Use `##` for sections and `###` under them; headings get an anchor
  from their text.
- Link to another page by its route and anchor: `[finding IDs](/cli/doctor#finding-ids)`.
  Relative links and links to `.md` files do not resolve.
- A TypeScript example imports from the real package and calls members that
  exist; guard a platform-only member with `Platform.OS` in the same block.
- Name a CLI error code or finding ID in a code span exactly as the CLI prints
  it.
- A diagram is an SVG file in `public/diagrams/`, placed with
  `![what it shows](/diagrams/<name>.svg)`. Give it dark colors in a
  `prefers-color-scheme` block, keep it readable on a phone, and say in the
  alt text everything the picture says.
- A fenced code block names its language (`bash`, `ts`, `tsx`, `json`,
  `yaml`, `swift`, `kotlin`, `rust`, `xml`, or `text` for output), and
  `title="crosstive.json"` after it names the file it shows. The build colors
  it and adds the language label, the Copy button, and Expand on a long one; `LANGUAGE_LABELS` in
  `vite.config.ts` holds the labels.
- Raw HTML is not needed. If a page seems to need a component, the content is
  probably data: put it in a JSON file under `content/` and render it once.

## Release cards

`content/updates.json` is the list of cards on `/updates`, newest first.

````json
{
  "id": "kv-compact-2027-01-15",
  "date": "2027-01-15",
  "title": "Kv compaction",
  "summary": "At most two sentences.",
  "sections": [
    { "title": "Modules", "items": ["`@crosstive/kv` adds `compact`."] }
  ],
  "example": "```ts\nawait Kv.compact();\n```",
  "version": "0.2.0",
  "packages": ["crosstive", "@crosstive/kv"]
}
````

- `sections[].title` is one of `Spec <version>`, `Runtime and CLI`,
  `Modules`, `Integration notes`, in that order. Leave out an empty one.
- An item is one sentence and links to the page that explains it. Texts are
  inline Markdown; a package in a code span links to its page by itself, and
  `audit:docs` checks every link.
- `example`, optional, is one fenced code block that shows the main change.
  The home page shows it too.
- `packages` names every package of the release. The version links to the
  release tagged `releaseTag(version)` from `lib/content.mjs` and to npm; do
  not write the URLs.

`src/components/ReleaseCards.tsx` renders the cards, and `llms-full.txt`
carries them as Markdown.

## Home page and playground

- `src/components/Home.tsx` lays out `/`: the quick start, the Markdown of
  `content/index.md`, then tiles made from the pages' titles and
  descriptions, so a tile never repeats text by hand. A new module needs an
  icon in `MODULE_ICONS`.
- `/playground` shows the web build of `apps/example` and the source of the
  sample that is open. Both come from the app:
  `apps/example/src/samples/samples.json` lists the samples under their
  groups, and
  `bun run docs:example` builds the app into `public/example/`, which Git
  ignores. The Docs workflow runs it before the site's own build. To work on
  the page, run it once. `TryIt.tsx` links each module's page to its sample
  from the same list, and `bun run audit:parity` fails for an implemented
  module without one.

```bash
bun run build:rust --platform web
bun install --cwd apps/example
bun install --cwd apps/ui
bun run docs:example
```

The same command builds `apps/ui` into `public/ui-example/`. A page with a
`ui <component>` section shows that component's example from it, above the
text. Every file of `packages/ui/examples/` is one example: a complete screen
that compiles as it is, since the page prints it. `bun run docs:example ui`
builds this app alone.

`bun run docs:storybook` builds the Storybook of `packages/ui/stories` into
`public/storybook/`, which the site serves at `/storybook/`. Git ignores it too.

## How the site is built

| Path                       | Holds                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content/`                 | Pages, `nav.json`, `updates.json`                                                                                                                             |
| `site.json`                | Site name, tagline, canonical origin, repository URL                                                                                                          |
| `lib/`                     | The content model: front matter, routes, generated sections. Plain JavaScript with no dependencies, shared with `scripts/audit-docs.mjs` and `scripts/agent/` |
| `src/`                     | The React shell: header, sidebar, contents, search, release cards                                                                                             |
| `src/generated/cli.json`   | Generated. `crosstive schema --json` data                                                                                                                     |
| `scripts/generate.mjs`     | Writes `src/generated/cli.json`                                                                                                                               |
| `scripts/prerender.mjs`    | Writes one HTML file per route, `sitemap.xml`, and `robots.txt`                                                                                               |
| `scripts/share-images.mjs` | Draws `/share/<route>.png`, the picture a shared link shows, from the page's title and description                                                            |
| `scripts/example.mjs`      | Writes `public/example/`, the web build of `apps/example`                                                                                                     |
| `public/llms*.txt`         | Generated by `cd scripts/agent && bun run compile:ai`                                                                                                         |

- **Markdown is converted at build time.** `vite.config.ts` turns
  `page.md?body` into the HTML of the body and its generated sections with
  their headings, and `page.md?meta` into the front matter. The browser never
  loads a Markdown parser, the CLI schema, or an API reference as data.
- **The search runs in the browser.** The build writes every section of every
  page into one file, which loads when a reader first opens the search.
  `lib/search.mjs` ranks the matches.
- **Every route is prerendered.** `bun run build` writes
  `dist/client/<route>.html` with the page's text, title, description, and
  canonical URL in the first response, and the picture a shared link shows. GitHub Pages serves it at the clean
  URL; a route with pages below it also gets `<route>/index.html`.
- **Links are full page loads.** There is no client router. The script
  hydrates the page it was served with and adds conveniences: search, the
  theme button, hiding and resizing the sidebar, and marking the section being
  read. With JavaScript off every page still reads, and its menu works on a
  phone. `index.html` applies the reader's theme and sidebar before the first
  paint.
- **`content/404.md`** is served for an unknown address. It has a route and no
  sidebar entry, canonical URL, or sitemap entry.

Keep it this way: a feature that needs client state, a router, or a runtime
Markdown parser needs a reason a static page cannot meet.

## Checks

```bash
bun run generate:check   # repository root: cli.json and every reference.md are current
bun run audit:docs       # repository root: names, links, cards, generated sections
bun run docs:typecheck   # repository root
bun run docs:build       # repository root: build and prerender
```

Then read the changed page as rendered, on a desktop and a phone width:

```bash
cd packages/docs && bun run preview
```
