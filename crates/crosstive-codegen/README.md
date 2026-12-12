# crosstive-codegen

Reads Rust module specs into the IR and generates TypeScript, C, C++ (JSI), Rust, Swift, Kotlin, and each platform's build files.

**Owner:** `crates/crosstive-codegen`. **Status:** built. The shape of the
generated TypeScript API is a proposal until it passes the
[Public Contract Design Gate](../../knowledge/internal/02-architecture.md#public-contract-design-gate).

| Path               | Contents                                                                           |
| ------------------ | ---------------------------------------------------------------------------------- |
| `src/parse.rs`     | Spec source → IR, with every spec error and its position                           |
| `src/manifest.rs`  | The one list of module directories and generated file paths                        |
| `src/lang/`        | One plugin per language or glue layer: `ts`, `c`, `cpp`, `rust`, `swift`, `kotlin` |
| `src/platform/`    | One packaging plugin per platform: `ios`, `android`, and the autolinking config    |
| `src/workspace.rs` | Finds modules, writes or checks generated files, removes stale ones                |
| `tests/`           | Golden output of the two fixtures; one case per spec error                         |

Run it with `bun run generate` and `bun run generate:check` from the
repository root. Adding a language or a platform is described in
[`specs/module-spec/CONVENTION.md`](../../specs/module-spec/CONVENTION.md#adding-a-language-or-a-platform).
