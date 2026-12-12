# Crosstive Style Guide For Gemini

Review crosstive pull requests against the repository's own rules. `AGENTS.md`
routes to them, and the detailed source of truth is `knowledge/internal/` plus
each owner's `CONVENTION.md` or `AGENTS.md`. This file only says where to look.

| When the pull request touches       | Apply                                         |
| ----------------------------------- | --------------------------------------------- |
| Names of members, types, files      | `knowledge/internal/01-naming-conventions.md` |
| Directories, ownership, contracts   | `knowledge/internal/02-architecture.md`       |
| Rust, Swift, Kotlin, TS, C++ code   | `knowledge/internal/03-coding-style.md`       |
| A module or its spec                | `knowledge/internal/04-modules.md`            |
| Documentation or release notes      | `knowledge/internal/05-docs-patterns.md`      |
| Commits, versions, checks, releases | `knowledge/internal/06-git-deployment.md`     |
| The CLI                             | `knowledge/internal/08-cli.md`                |

Always flag:

- A hand edit to a generated file. The list is in `AGENTS.md` under
  "Auto-Generated Files".
- A changed public contract (Rust public types, traits, attributes, CLI
  commands or flags, config formats, generated TypeScript API shape) that the
  pull request does not call out for the Public Contract Design Gate.
- A version field or `crosstive-versions.json` changed outside the release
  workflow.
- CI or release pipeline configuration (a hosted-CI workflow file, a GitHub
  Actions workflow, EAS). The only workflows are `docs.yml`, which deploys the
  docs site, and `release.yml`, which publishes to npm.
