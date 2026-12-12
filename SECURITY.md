# Security Policy

## Reporting a Vulnerability

Report suspected security vulnerabilities **privately**. Do not open a public
GitHub issue.

Use GitHub's private vulnerability reporting on this repository
(Security → Report a vulnerability).

Include the affected crate, package, or module (for example
`crates/crosstive-runtime`, `packages/core`), a description of the issue,
reproduction steps or a proof of concept, and the impact you believe it has.

You will receive an acknowledgment within 72 hours. We follow coordinated
disclosure: give us a reasonable window to ship a fix before any public
disclosure, and we will credit reporters in the release notes unless you prefer
otherwise.

## Scope

This policy covers everything in this monorepo:

- Rust crates under `crates/`, including the code generator and the CLI
- Native runtimes (`packages/core`) and the generated
  binding code they load
- Official modules under `modules/`
- The npm launcher and prebuilt CLI binary packages
- The app template (`packages/template`) and the documentation site
  (`packages/docs`)

The JS ↔ native boundary and the published binaries are the highest-sensitivity
areas.

## What Counts as a Vulnerability

**In scope:**

- Memory unsafety reachable from JavaScript through generated bindings or the
  runtime (out-of-bounds access, use-after-free, data races)
- A code generator or CLI defect that executes untrusted input or writes
  outside the project directory
- A `build` defect that grants an app a permission or entitlement the app's
  configuration and its modules did not declare
- Tampering, dependency confusion, or provenance gaps in a published artifact
- Leaking secrets or user data through logs, errors, or module surfaces

**Not a vulnerability on its own:**

- Behavior that requires a compromised device, a jailbroken or rooted OS, or an
  attacker-run debugger against their own app
- Missing hardening that is not exploitable
- Platform behavior owned by Apple or Google
- Vulnerabilities in a peer dependency the host application selects and
  versions (React Native included); report those to that project, and tell us
  if crosstive forces a vulnerable range

If you are unsure, report it.

## Supported Versions

Security fixes land on `main` and ship in the next release of each affected package; the latest published version
of each package is supported.
