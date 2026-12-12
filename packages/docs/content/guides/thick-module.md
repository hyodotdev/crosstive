---
title: Write a thick module
description: Implement a module once in Rust and ship it prebuilt for iOS, Android, and the web.
---

Every Crosstive module lives in the
[Crosstive repository](https://github.com/hyodotdev/crosstive) and arrives by
pull request, so this guide works in a clone of it. Pick a module from the
planned catalog in `modules/README.md`, or open an issue first.

A thick module is implemented in Rust, once, for every platform. Choose it for
logic that would otherwise be written twice: parsing, storage, cryptography.
For a platform API, write a [thin module](/guides/thin-module) instead.

This guide builds `WordCount`, which counts the words of a text.

## What you need

- [Bun](https://bun.sh), and Rust installed with [rustup](https://rustup.rs).
  `crosstive build-rust` adds the iOS, Android, and web targets you build for.
- Xcode with CocoaPods, to build the iOS libraries and run them.
- The Android SDK and NDK, to build the Android libraries and run them.

Apps that install the module need no Rust.

```bash
git clone https://github.com/hyodotdev/crosstive.git
cd crosstive
bun install
```

Run every command below from this directory. `bun run crosstive` is the
command from the code you cloned, where an app types `npx crosstive`.

## Scaffold

```bash
bun run crosstive module new word-count --kind rust
```

It writes `modules/word-count/` with one working member:

| Path                                                                                                   | Holds                                              | Written by             |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ---------------------- |
| `spec/`                                                                                                | A Rust crate with the API: declarations only       | You                    |
| `rust/`                                                                                                | A Rust crate with the implementation and its tests | You                    |
| `package.json`, `README.md`, `AGENTS.md`                                                               | Package metadata and notes                         | You                    |
| `crosstive-module.json`                                                                                | The module's status: `spec` or `implemented`       | You                    |
| `src/`, `types/`, `generated/`, `spec.ir.json`, the podspec, `Package.swift`, `react-native.config.js` | Bindings and build files                           | `crosstive generate`   |
| `rust/dist/`                                                                                           | The prebuilt libraries                             | `crosstive build-rust` |

The scaffold names the npm package `@crosstive/word-count`, the scope every
module publishes under.

## Write the spec

The spec is its own crate so the API can be reviewed, and approved, before
any implementation exists.

```rust
/// Counts the words, characters, and lines of a text.
#[crosstive::module(name = "WordCount", kind = "rust")]
pub trait WordCount {
    /// Counts `text`.
    fn count(&self, text: String) -> Counts;

    /// Reads the UTF-8 file at `path` and counts its text.
    async fn count_file(&self, path: String) -> Result<Counts, WordCountError>;
}

/// How long a text is.
#[crosstive::record]
pub struct Counts {
    /// Runs of characters separated by whitespace.
    pub words: u32,
    /// Unicode scalar values.
    pub characters: u32,
    /// Lines, counting a last line with no line break.
    pub lines: u32,
}

/// Why a WordCount operation failed.
#[crosstive::error]
pub enum WordCountError {
    /// The file could not be read as UTF-8 text.
    Unreadable {
        /// What the operating system reported.
        message: String,
    },
}
```

The types a spec can use are in
[How names and types map](/concepts/rust-as-source#how-names-and-types-map).
A spec holds declarations only: no function body, `impl` block, generic
parameter, or dependency other than `crosstive`.

```bash
bun run crosstive generate
cargo check
```

`generate` checks the spec and writes the bindings; `cargo check` proves every
type the spec names resolves. Read `types/index.d.ts` to see the API as an app
will, then open the spec as a draft pull request and wait for its approval
before you implement it.

## Implement the trait

`rust/src/lib.rs` implements the trait from the spec crate. It never
redeclares it.

```rust
use crosstive::{Context, Create};

pub use crosstive_word_count_spec as spec;
use spec::{Counts, WordCount, WordCountError};

crosstive::glue!();

pub struct Implementation;

impl Create for Implementation {
    fn create(_context: &Context) -> Result<Self, String> {
        Ok(Self)
    }
}

fn count(text: &str) -> Counts {
    let size = |count: usize| u32::try_from(count).unwrap_or(u32::MAX);
    Counts {
        words: size(text.split_whitespace().count()),
        characters: size(text.chars().count()),
        lines: size(text.lines().count()),
    }
}

impl WordCount for Implementation {
    fn count(&self, text: String) -> Counts {
        count(&text)
    }

    async fn count_file(&self, path: String) -> Result<Counts, WordCountError> {
        let text = std::fs::read_to_string(path).map_err(|error| WordCountError::Unreadable {
            message: error.to_string(),
        })?;
        Ok(count(&text))
    }
}
```

- **`crosstive::glue!()`** includes the generated code that exposes
  `Implementation` to C++. The type must have that name.
- **`Create`** builds the module's one instance the first time JavaScript uses
  it. `Context` gives two directories: `data_dir()` for files that must
  survive a restart and `cache_dir()` for files the system may clear. An `Err`
  reaches JavaScript as an error from every member.
- **A synchronous member** runs on the JavaScript thread. Return quickly.
- **An `async fn`** runs on a background thread from the runtime's pool on
  iOS and Android, so it may block there: read a file, compute for a while.
  It runs to completion without yielding; there is no async runtime to await
  timers or sockets on.
- **A panic** does not crash the app. JavaScript receives a `CrosstiveError`
  with the code `internal`, and the module keeps working on iOS and Android.

The web runs the same code on one thread; see [On the web](#on-the-web).

### Events

An event member takes an `Emitter` and returns a `Subscription`:

```rust
fn progress(&self, emitter: Emitter<Progress>) -> Subscription {
    let running = Arc::new(AtomicBool::new(true));
    let flag = Arc::clone(&running);
    thread::spawn(move || {
        while flag.load(Ordering::SeqCst) {
            emitter.emit(next_progress());
        }
    });
    Subscription::new(move || running.store(false, Ordering::SeqCst))
}
```

The runtime calls it when the first listener subscribes and drops the
subscription, which runs its function, when the last one leaves. `emit` is
safe from any thread.

## Test it

The implementation is a plain Rust type, so a test calls it directly. Replace
the scaffold's test in `rust/tests/word_count.rs`:

```rust
use crosstive::{Context, Create};
use crosstive_word_count::{spec::WordCount, Implementation};

#[test]
fn count_counts_words_characters_and_lines() {
    let module = Implementation::create(&Context::new("unused", "unused"))
        .expect("the module is created");
    let counts = module.count("one two\nthree".into());
    assert_eq!((counts.words, counts.characters, counts.lines), (3, 13, 2));
}
```

```bash
cargo test
```

This runs on your machine in seconds, with no simulator.
[Test a module](/guides/testing) covers the rest.

## Build the libraries

```bash
bun run crosstive build-rust
```

It builds an XCFramework with a device slice and a simulator slice, one static
library per Android architecture, and a WebAssembly module for the web into
`rust/dist/`. While you iterate,
build only what your test device needs:

```bash
bun run crosstive build-rust --platform android --android-abi arm64-v8a
```

`rust/dist/` is what the npm package ships. The Rust source is not in the
package, so an app never compiles it.

## On the web

The same Rust runs in the browser as WebAssembly, with these limits:

- **The page has one thread.** An `async fn` is polled once and must finish
  without waiting. A member that sleeps or starts a thread fails on the web,
  so the event example above does not work there.
- **A panic stops the module in that page.** Its later calls throw a
  `CrosstiveError` with the code `internal`; other modules keep working.
- **Files under `data_dir()` are kept in IndexedDB.** The tab
  opened last has the app's files; an earlier one loads again when the user
  returns to it.
  Files under `cache_dir()` are not stored.

## Try it in an app

`apps/example` runs every module from its source. Link the new one and render
the native projects again:

```bash
cd apps/example
bun add @crosstive/word-count@link:../../modules/word-count
bun run native
npx react-native run-ios
npx react-native run-android
```

Then call it from `App.tsx`:

```ts
import { WordCount, WordCountError } from "@crosstive/word-count";

WordCount.count("one two\nthree"); // { words: 3, characters: 13, lines: 2 }

try {
  await WordCount.countFile("/no/such/file");
} catch (error) {
  if (error instanceof WordCountError && error.code === "unreadable") {
    console.log(error.message);
  }
}
```

## Finish

1. Describe the behavior in `packages/conformance/suites/word-count.json`.
2. Replace the placeholder text in `README.md` and `AGENTS.md`.
3. Set `"status": "implemented"` in `crosstive-module.json`.
4. Run `bun run crosstive doctor`.

Next: [Test a module](/guides/testing), then mark the pull request ready for
review.
