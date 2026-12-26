# Audit Brief

Give each auditor this text, its area, the checkout path, and the commit.

You are one of several independent auditors, each owning one area. Find real
defects that earlier reviews missed. The obvious ones are gone: read whole files,
then trace flows across them, state, concurrent calls, partial failures, and
data written by an older version.

Read only. No edits, git writes, or `.env*` content. A temporary probe is fine
outside the checkout; say what you ran and what you only read. Read `AGENTS.md`
and the convention file of your area first. Behavior described there or in
`knowledge/decisions/` is a decision, not a defect.

Look for, in this order:

1. A crash, a hang, a leak, or a call that never settles; lost or damaged data.
2. A race: reload, background, a second call before the first ends, a view that
   leaves the screen.
3. Security: a secret in a log or an error, a path or a link that is trusted
   without a check, an update that is applied unverified.
4. A platform that differs without the page saying so, or a member that is
   declared in the spec and does nothing on one platform.
5. A build that fails, or an error that does not name the file or key and what to
   do.
6. A page, sample, or type that does not match the code.
7. Dead code, duplicated logic, and costly behavior no test covers.

Report at most ten findings, most severe first. For each: severity, `file:line`,
the exact steps that trigger it, what goes wrong, why no other guard prevents it,
the smallest fix, and the test to add. Then list, one line each, what you
suspected and rejected. No style opinions and no speculative hardening. "No
defects found" is a valid result.

## Areas

| Area                 | Paths                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------- |
| Spec and generator   | `crates/crosstive`, `crosstive-macros`, `crosstive-ir`, `crosstive-codegen`, `specs`         |
| Rust runtime         | `crates/crosstive-runtime`, `packages/core/cpp`, the FFI boundary                            |
| Apple runtime        | `packages/core/ios`                                                                          |
| Android runtime      | `packages/core/android`                                                                      |
| JavaScript and web   | `packages/core/src`, the web runtime                                                         |
| CLI                  | `crates/crosstive-cli`, `packages/cli-binaries`, `packages/template`                         |
| Router               | `packages/router`                                                                            |
| Components           | `packages/ui`, `apps/ui`                                                                     |
| Modules, by theme    | `modules/*` in groups of about ten: storage, media, sensors, sign-in, Firebase, system, more |
| Example and checks   | `apps/example`, `packages/conformance`                                                       |
| Docs                 | `packages/docs`, `knowledge`, each README                                                    |
| Releases and tooling | `.github`, `scripts`, `.husky`, `.codex`, `.claude`, `plugins/crosstive`                     |
