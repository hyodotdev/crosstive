# Docs Consistency Rules — Single Source of Truth (SSOT)

> **Priority: MANDATORY**
> Hand-written documentation may reference only what the spec declares.

Docs drift the same way everywhere: a page claims one field, default, or enum
value, and the code exposes another. These rules, and the companion audit
`bun run audit:docs`, catch that before review. The audit checks hand-written
docs against the committed IR snapshots and the committed CLI schema.

## Sources of Truth

When two places disagree, the upstream wins:

```text
Rust spec            →  IR snapshot          →  generated bindings    →  docs page
(modules/*/spec)        (modules/*/spec.ir.json)  (TS / Swift / Kotlin)   (packages/docs)
```

- **Rust spec**: the contract and the canonical doc string. `///` comments
  propagate to TSDoc, Swift docs, KDoc, and the API reference through
  `bun run generate`.
- **IR snapshot**: the machine-readable contract. It is what the docs audit,
  the semver audit, and the API reference generator read. Nothing else parses
  Rust for these purposes.
- **Generated bindings**: never hand-edited. If a binding is wrong, the spec or
  the generator is wrong.
- **CLI schema** (`crosstive schema --json`): the source for command and flag
  documentation. `packages/docs/src/generated/cli.json` is its committed
  snapshot; `bun run generate` writes it and `bun run generate:check` fails
  when it is stale.
- **Docs pages**: the surface users read. API reference and flag tables are
  generated; hand-written prose must match the layers above.

Version numbers in docs come from `crosstive-versions.json` and package
metadata, never from a typed-in literal.

## Rules

Rule numbers follow the openiap audit this one is modeled on; numbers that
covered store-specific content are unused. Each rule says what
`bun run audit:docs` enforces; the rest of the rule is checked in review.

### R1 — Doc comment parameter names match the signature

A `@param` (or Swift/KDoc equivalent) in hand-written code names the parameter
the function actually declares. Generated doc comments satisfy this by
construction; the rule applies to hand-written helpers and native
implementations.

### R2 — Defaults are stated once

A default value is stated in the spec doc comment and nowhere else by hand. A
docs page that needs to mention it links to the generated reference. When a
default changes, edit the spec, regenerate, and reread the affected guides.

### R3 — Docs reference real modules, members, and fields only

Every module, method, event, record, and field named in hand-written docs
exists in an IR snapshot.

**Audit:** every `Module.member` mention of an official module, in prose or
code, names a method or an `on<Event>` listener the IR has. Field names are
not resolved.

### R4 — Enum and error values listed in docs exist

Enum variants and error codes mentioned in docs appear in the IR with that
spelling for the language shown. Compare against generated names and values,
not a copied list.

**Audit:** in a code block that imports an official module, a string compared
with `.code` or passed where the block uses an enum is a value the IR has, or
one of the framework codes `unavailable` and `internal`.

### R5 — Internal links resolve

Every internal docs link points to a page that exists. Link to the precise
anchor when the target page documents more than one item.

**Audit:** a link is an absolute route; the page exists; the anchor is a
heading of that page, generated sections included. The sidebar and the pages
name each other exactly once.

### R6 — Version and platform constraints are honest

A statement such as "requires iOS N" or "React Native 0.88.1 or later" must be
traceable to the vendor's documentation or to a pinned version in this
repository. Quote the requirement; do not paraphrase a version from memory.

### R7 — Code examples follow the real generated API

An example imports from the real package entry point and calls members with the
generated signatures. Prefer snippets taken from `apps/example` or a tested
fixture.

**Audit:** an import from `crosstive` or `@crosstive/*` names a package that
exists and names it exports. A page may import the module it scaffolds with
`crosstive module new <name>`. A module's page says `npx crosstive add <name>`
for every module its examples import. Argument types and return values are not
checked; an example still needs a real build.

### R8 — Async platform-only members are guarded

An example that calls an async member some platform lacks shows the platform
guard, because the Promise rejects there. A synchronous one needs none: its type
includes the `null` it returns. The page states what the member does on the
unsupported platform, using the generator's defined behavior.

**Audit:** a code block that calls such an async member also reads `Platform.OS`
or `Platform.isTV`.

### R9 — Package release lists use links

Every package and version in a card's `Package Releases` block links to its
release. A card written ahead of a release links the expected tag.

**Audit:** a card has the fields and section order of the
[card format](./05-docs-patterns.md#card-format), a summary of at most 50
words, and only packages this repository publishes, each with a version. The
link is derived from that pair, so it cannot be missing.

### R10 — Version metadata stays synced

Versions shown on the site match `crosstive-versions.json` and package
metadata. `bun run audit:versions` owns the manifest side of this check.

**Audit:** the newest card that lists a package gives a version at or above
the one in that package's metadata, so a released version always has a card.

### R11 — Removed members leave one canonical contract

When a member is removed or renamed, hand-written docs stop showing the old
name except in a migration note that names the replacement. The audit fails on
a removed name outside a migration note.

### R12 — Generated reference is not hand-edited or duplicated

An API reference page or CLI flag table is generator output. A hand-written
copy of a signature, field table, or flag table elsewhere on the site is a
violation; link to the generated section.

**Audit:** every CLI command has a page with `generated: flags <command>` and
every module one with `generated: api <module>`; each module's README says
where it works, in the words its spec gives; a section names something
that exists; no page or module README holds a `Flag`, `Member`, or `Method`
table whose first column is code.

### CLI names are real

A page names only commands, flags, error codes, and finding IDs the CLI has.

**Audit:** in prose and shell examples, `crosstive <command>` is a command of
the schema and its `--flags` belong to that command; an `UPPER_SNAKE` code
span is an error code; an `area/kebab-name` code span is a finding ID. Write a
directory with a trailing slash (`ios/`) so it is not read as a finding ID.

## What The Audit Does Not Prove

`audit:docs` proves that names exist and links resolve. It does not prove that
prose is correct, that an example runs, or that a page is understandable. R1,
R2, R6, and R11 have no automated check. Do not describe a broader guarantee
than the script provides; add a focused, fault-tested rule when a new class of
drift appears.

## Audit Script

`scripts/audit-docs.mjs` reads every page under `packages/docs/content/`, the
release cards, and each module's `README.md`. It cross-references them with
`modules/*/spec.ir.json`, the exports of `packages/core`, and
`packages/docs/src/generated/cli.json`, and prints a punch list with file,
line, rule, and the offending reference. Exit code 1 means at least one drift;
0 means clean. It reads pages through `packages/docs/lib/`, the code the site
renders them with.

`scripts/audit-docs.test.mjs` feeds it known-bad fixtures and asserts each
rule fires. `bun run audit:docs` runs the tests, then the audit.

## Pre-Commit Checklist

Before pushing a docs or spec change:

```bash
bun run generate:check     # bindings and IR snapshots are current
bun run audit:docs         # hand-written docs reference real symbols
bun run audit:versions     # version mirrors agree
```

Then build the site with `bun run docs:build` and read the changed pages as
rendered. After editing a page, run `cd scripts/agent && bun run compile:ai`
so `llms.txt` and `llms-full.txt` carry the change.
