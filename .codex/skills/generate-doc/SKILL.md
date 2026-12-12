---
name: generate-doc
description: Write or update crosstive documentation pages and release-note cards in packages/docs. Use when the user asks to document a feature, write a guide, or add release notes.
---

# Generate Doc

The rules live in `knowledge/internal/` and `packages/docs/` and are not
restated here:

- `knowledge/internal/05-docs-patterns.md`: the Reader-First Writing Standard,
  the site sections, Docs Ship With The Change, and the release card rules.
- `knowledge/internal/07-docs-consistency.md`: what a page may name, and what
  `bun run audit:docs` enforces.
- `packages/docs/CONVENTION.md`: front matter, generated sections, the card
  fields, and how the site is built.

## A page

1. Create or edit `packages/docs/content/<id>.md`. A new page is listed once
   in `content/nav.json`.
2. Never write an API reference, a flag table, or a code table. Name the
   section in `generated:`; to change its text, change the spec's `///`
   comment or the CLI's description and run `bun run generate`.
3. Take examples from `apps/example` or run them. Replay a guide's commands in
   a clean project when they change.

## A release card

Add or update the newest entry of `packages/docs/content/updates.json` in the
change that alters a published package. Write it as already published, with
every package the release will publish and its expected version.

## Check

```bash
bun run audit:docs
bun run docs:build
cd scripts/agent && bun run compile:ai
```

Then read the changed page as rendered, at a desktop and a phone width
(`cd packages/docs && bun run preview`), with JavaScript off once.
