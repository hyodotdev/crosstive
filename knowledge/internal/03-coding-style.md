# Crosstive Coding Style

> **Priority: MANDATORY**
> All code must follow these style guidelines.

## General Principles

### KISS and SSOT Are Release Requirements

Prefer the simplest correct design that satisfies verified requirements. KISS
does not justify skipping error handling, lifecycle safety, tests, or public
contracts; it requires meeting them with the fewest independent concepts.

- Give each stateful resource one clear owner and one terminal cleanup path.
  Pass or reference that owner instead of creating fallback stores, caches, or
  managers at multiple layers.
- Keep each fact in one canonical source. The Rust spec owns the contract;
  generate or link mirrors. Never maintain equivalent types, versions, or copy
  lists in parallel files.
- Reuse an existing abstraction when it already owns the invariant. Add a
  helper only for real reuse, a necessary platform boundary, or isolated
  testing; keep single-use helpers local.
- Do not add speculative configuration, indirection, background work, or
  state. Every new layer must name the invariant it protects, its owner, its
  cleanup, and the test that proves it is needed.
- When fixing a bug, first look for state or code that can be deleted or
  consolidated. Prefer one understandable path over several defensive
  fallbacks.

### Clean Up Once It Works

A change is not done when it first passes. Reread the diff and the code it
touches for smells, and fix them without being asked, including smells you meet
in code the change does not touch:

- duplicated logic, parallel branches that compute one decision, and helpers
  copied between files or languages;
- layers, fallbacks, or checks that another part of the system already
  guarantees;
- `as any`, which is never allowed. Type the value or narrow it; in tests, use
  typed fixtures, and mark input a test passes on purpose to reach a runtime
  check with `// @ts-expect-error` and the reason. `as unknown as T` hides the
  same problem;
- comments the code now contradicts, comments longer than their point, and
  dead or unreachable code.

Rerun the checks afterwards: a cleanup that changes behavior is a bug.

### Generated Code

Never edit a generated file. Fix the generator or the spec and run
`bun run generate`. Generated code must be readable: it is what a module author
reads when a binding misbehaves. A generator change that makes output harder to
read needs a reason.

### Explicit Over Implicit

State types and intent. Public functions declare their return type in every
language. Each function or type does one thing.

## Rust Rules

- `cargo fmt --check` and `cargo clippy --workspace -- -D warnings` pass. Do
  not silence a lint with `#[allow]` without a one-line reason.
- Return `Result<T, E>` with a typed error. No `unwrap()`, `expect()`, or
  `panic!` in library code paths reachable from JS; tests and build scripts may
  use them.
- A panic must never cross an FFI boundary. The runtime catches it at the
  boundary; module code does not rely on that as error handling.
- `unsafe` is allowed only at FFI boundaries. Each `unsafe` block has a
  `// SAFETY:` line stating the invariant the caller upholds.
- Spec types use only the
  [supported type set](./02-architecture.md#generation-pipeline-planned-stage-1).
  Do not expose a type alias or generic that hides an unsupported type.
- Keep the spec file free of implementation. A thick module's logic lives
  beside the spec, not inside the trait declaration.
- Prefer borrowing inside a crate; spec signatures take owned values because
  they cross the boundary.

```rust
// CORRECT - typed error, no panic path
fn get(&self, key: String) -> Result<Option<String>, KvError> {
    let entry = self.store.read(&key).map_err(KvError::from)?;
    Ok(entry)
}

// INCORRECT - a corrupted store crashes the app
fn get(&self, key: String) -> Option<String> {
    self.store.read(&key).unwrap()
}
```

## Swift Rules

- Use `guard` for early exit instead of nested `if`.
- Prefer `struct` for data; use `final class` only for reference semantics or
  when an implementation holds platform state.
- Use `async`/`await`; do not add completion-handler variants.
- A thin module implements the generated protocol exactly. Do not add public
  members the spec does not declare.
- `bun run lint:swift` checks hand-written Swift with swift-format;
  `.swift-format` holds the settings. `swift format format -i <file>` applies
  them.

```swift
// CORRECT
func authenticate(reason: String) async throws -> Bool {
    guard context.canEvaluatePolicy(policy, error: nil) else {
        throw DeviceError.unavailable
    }
    return try await context.evaluatePolicy(policy, localizedReason: reason)
}
```

## Kotlin Rules

- Use `data class` for models and `when` instead of `if`/`else` chains.
- Use `suspend` functions; do not add callback variants.
- A thin module implements the generated interface exactly.
- JNI entry points are generated. Hand-written Kotlin never declares
  `external fun`.
- `bun run lint:kotlin` checks hand-written Kotlin with ktlint;
  `.editorconfig` holds the settings. `ktlint --format <file>` applies them.

## TypeScript Rules

- Declare explicit return types on exported functions.
- `const` by default; `interface` for object shapes, `type` for unions and
  tuples.
- A private helper used by one function is declared inside it. Keep helpers at
  file scope only when they are exported, reused, or need a stable identity for
  tests.
- Hand-written TypeScript in a module (`modules/<name>/src/`) is a thin helper
  over the generated facade. It adds no behavior the spec does not declare and
  re-exports generated types instead of redefining them.

## C++ Rules

- Hand-written C++ is limited to the shared JSI glue in the runtimes.
  Per-module C++ is generated.
- Own resources with RAII (`std::unique_ptr`, `std::shared_ptr`); no raw
  `new`/`delete`.
- Touch `jsi::Runtime` only on the JS thread. Work finished on another thread
  returns through the runtime's call invoker.
- Convert a native failure to a JS error at the boundary. No C++ exception
  crosses into Rust, Swift, or Kotlin.
- Copy bytes only when ownership requires it, and say why in a comment where a
  copy is made on a hot path.

## Error Messages

Be specific and actionable: name the thing and the fix.

```text
CORRECT    Unsupported type `Rc<String>` at modules/kv/spec/src/lib.rs:14.
           Use an owned `String`.
INCORRECT  Codegen failed
```

## Comments

### Keep Them Short

A comment costs reading time on every future visit. Default to one line; two
or three only when the reasoning needs them. AI-authored comments consistently
over-explain, so an agent applies this checklist before committing.

Delete a comment when it:

- restates the code;
- narrates the change or its history (that belongs in the commit message);
- explains a language feature or a well-known API;
- repeats what a name, type signature, or nearby test already says;
- editorializes (`// note that`, `// important`).

Keep a comment when it records something the code cannot show:

- a non-obvious constraint;
- a platform quirk that looks like a mistake without it;
- why an obvious alternative was rejected;
- a `// SAFETY:` invariant.

```rust
// CORRECT - one line, states the constraint
// compact holds the write lock; reads wait until it returns.

// INCORRECT - narrates history
// Previously compact ran without the lock, which let a read see a half-written
// file. This was found during review and has now been changed to take it.
```

### Write for a Human Reading It Cold

- Lead with the point: the constraint or the reason first.
- One idea per comment, in short sentences.
- Use ordinary words and name concrete things: the platform, the file, the
  thread.
- Say it once. A rule explained in a file header is not repeated at each use.
- Leave out how the code got here. That history is in git.

### Spec Doc Comments Are Not the Docs Site

A `///` comment on a spec item is copied into TSDoc, Swift docs, KDoc, and the
API reference. One per-platform paragraph there becomes the same paragraph in
every generated file.

Keep in the doc comment: one line saying what the member does, the contract
point a caller gets wrong without it, and required availability or deprecation
metadata. Move per-platform behavior, OS version matrices, and worked examples
to the module's docs page.

```rust
// CORRECT - the contract
/// Returns the stored value, or `None` when the key is missing.
fn get(&self, key: String) -> Result<Option<String>, KvError>;

// INCORRECT - reprints the docs page into every generated language
/// Returns the stored value. On iOS this reads from the app container and on
/// Android from the files directory; see the table below for how each OS
/// version handles ...
fn get(&self, key: String) -> Result<Option<String>, KvError>;
```
