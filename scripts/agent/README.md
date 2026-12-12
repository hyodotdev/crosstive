# Agent Context Compiler

Compiles the crosstive knowledge base into one shared reference for AI agents,
and the docs pages into the public `llms` files. Run it after editing anything
under `knowledge/` or `packages/docs/content/`.

```bash
cd scripts/agent
bun run compile:ai           # write the outputs
bun run compile:ai --check   # fail when a checked-in output is stale
```

It writes:

- `knowledge/_agent-context/context.md` from `knowledge/internal/`,
  `knowledge/external/`, and `knowledge/decisions/`
- `packages/docs/public/llms.txt`, an index of the docs pages, and
  `llms-full.txt`, the pages themselves with their generated API references
  and CLI tables. Both take their header from the root `package.json` and
  `crosstive-versions.json`. Neither holds a decision record: an ADR keeps
  the history of commands that are gone, so `llms.txt` only links their
  index.

A docs page is read through `packages/docs/lib/`, the same code the site
renders it with, so the `llms` files and the site cannot differ.

The output carries no timestamp, so the same sources always compile to the
same bytes. `context-files.ts` is the single list of inputs and outputs; the
pre-commit hook uses it to fail when the checked-in output is stale.

The compiler has no runtime dependencies. `bun install` is needed only for
`bun run typecheck`; `bun test` runs the unit tests.

How each agent picks up the instructions is described in
[`knowledge/internal/10-agent-tooling.md`](../../knowledge/internal/10-agent-tooling.md).
