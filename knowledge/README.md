# Crosstive Shared Knowledge Base

The Single Source of Truth (SSOT) for project rules. `AGENTS.md` routes agents
here; `internal/` wins whenever it disagrees with `external/`.

## Folder Structure

```text
knowledge/
├── README.md                        # This file
├── internal/                        # MANDATORY - project rules
│   ├── 01-naming-conventions.md    # Member, type, file, and package naming
│   ├── 02-architecture.md          # Ownership, design gate, layout, JS boundary
│   ├── 03-coding-style.md          # Rust / Swift / Kotlin / TypeScript / C++ style
│   ├── 04-modules.md               # Thick and thin module workflow, parity checklist
│   ├── 05-docs-patterns.md         # Docs writing standard, site sections, release notes
│   ├── 06-git-deployment.md        # Git conventions, checks, releases, versions
│   ├── 07-docs-consistency.md      # Documentation SSOT audit rules
│   ├── 08-cli.md                   # CLI output, exit codes, doctor findings
│   └── 10-agent-tooling.md         # Per-tool agent setup, compiled context, skills
├── external/                        # REFERENCE - external APIs
│   └── README.md                   # Index of external references
├── decisions/                       # ADRs: why a design was chosen
└── _agent-context/                  # COMPILED - shared agent context (generated)
    └── context.md
```

There is no `09`: the number is reserved so file numbers stay aligned with the
openiap knowledge base this one is modeled on.

## Priority

| Priority    | Source       | Purpose                                              |
| ----------- | ------------ | ---------------------------------------------------- |
| 1 (Highest) | `internal/`  | Must be followed exactly                             |
| 2           | `decisions/` | Records why; the resulting rule lives in `internal/` |
| 3           | `external/`  | API reference; adapt to internal rules               |

An accepted decision that changes a rule updates the matching `internal/` file
in the same change. When the two disagree, fix the disagreement instead of
picking one silently.

## Regenerating the Compiled Context

After editing `internal/` or `external/`:

```bash
cd scripts/agent && bun run compile:ai
```

This rewrites `_agent-context/context.md` and the docs `llms*.txt` files. See
[`internal/10-agent-tooling.md`](internal/10-agent-tooling.md#compiled-context).
