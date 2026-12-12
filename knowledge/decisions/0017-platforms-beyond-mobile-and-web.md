# 0017: Every platform from one spec, starting with the web

## Status

Accepted on 2026-12-19; Hyo approved it after the web and tvOS platforms were
built. Reviewed once by a second model before the spike; its required changes
are folded in below. The web platform is built as described here and passes
the example's checks in Chromium.

## Context

Expo targets iOS, Android, and the web. Hyo wants Crosstive to reach more
platforms than that from one structure, with every module specified in Rust
and behaving the same everywhere.

[0007](0007-module-c-abi-and-platform-plugins.md) makes a platform a registry
row plus plugins, with the module C ABI as the seam, and covers hosts that run
JSI. It names one gap: "A platform that cannot host JSI (none is planned)
would need a new layer above the C ABI." The web is that platform, and it is
the one Expo has and Crosstive does not.

The web breaks five assumptions of the current runtime:

1. **Threads.** Async members run on a thread pool that parks a worker until
   the future is ready ([0008](0008-wire-format-below-the-c-abi.md)).
   WebAssembly in a page has no threads.
2. **Callbacks.** The C ABI passes `done` and `emit` as C function pointers,
   and JavaScript cannot hand a JS function to WebAssembly as one.
3. **Files.** Kv keeps a log file under `Context::data_dir` with `std::fs`.
   A page has no file system that a synchronous call can read.
4. **Start-up.** Instantiating WebAssembly is asynchronous; `requireModule`
   and every sync member are synchronous.
5. **Panics.** WebAssembly targets abort on panic, so the runtime's
   `catch_unwind` does nothing and a panic traps the instance.

## Decision

### Platforms

1. **Crosstive targets the hosts that run the React Native version it pins,
   and the web.** Order: web, then tvOS (react-native-tvos tracks 0.88), then
   Windows and macOS when their React Native releases reach the pinned
   version. visionOS and Linux are not scheduled. A new host is added when
   its React Native matches the pin, not by supporting several React Native
   versions at once.
2. **The TypeScript facade is the same on every platform.** App code does not
   change between platforms. A member a platform cannot provide throws
   `CrosstiveError` with code `unavailable`, as today.
3. **New modules are thick (Rust) unless they need an OS API.** A thick module
   that is pure computation or file state gains a platform with no module
   code. A thick module that needs threads, sleeping, timers, or sockets does
   not run on the web until the runtime offers them as host imports; its web
   column says so.

### The web platform

4. **This amends the fixed decisions.** "React Native New Architecture
   (JSI/TurboModules) only" applies to native hosts. On the web, modules are
   reached through generated JavaScript glue, and the app renders with
   `react-native-web`. Crosstive still ships no renderer: `crosstive` and the
   modules import nothing from `react-native-web`; only the app and the
   template depend on it.
5. **A thick module compiles to `wasm32-wasip1`** as a `cdylib`, one `.wasm`
   per module, from the same crate (`cargo rustc --crate-type cdylib`, so the
   native `staticlib` build does not change). The C ABI is unchanged; its
   functions are the WebAssembly exports. One instance per module means a
   panic in one module does not stop another.
6. **The generated glue adds three exports, on wasm only**:
   `cts_<module>_alloc` for argument memory, and `cts_<module>_web_done` and
   `cts_<module>_web_emit`, which return pointers to trampolines that call the
   `crosstive.done` and `crosstive.emit` imports
   (`crosstive_runtime::web`). The host passes those pointers as `done` and
   `emit`, with a numeric context id, so the C ABI signature is the same on
   every platform.
7. **A generated JavaScript glue file replaces the C++ glue on the web**:
   `generated/web/<Module>.ts`, written from the IR by a new language plugin
   as `lang/cpp.rs` writes the C++ glue. It copies arguments into WebAssembly
   memory, reads results and errors in the wire format through a small codec
   in `packages/core`, and frees what the module hands out.
   [0008](0008-wire-format-below-the-c-abi.md)'s "JavaScript never
   serializes" still holds for app and facade code.
8. **The host never runs app code inside a module call.** An import copies
   the data, frees it, and settles the promise or calls the listener in a
   microtask. A context id is registered before the call that may use it, and
   the glue reads `memory.buffer` again after every call because memory can
   grow. This gives the web the ordering the native hosts get from hopping to
   the JS thread.
9. **An async member is polled once, on the page's thread.** A future that is
   ready completes the call, even before the export returns. A future that is
   not ready fails with `internal` ("cannot wait on the web"). A real executor
   with a host timer import is added when a module needs one. An async member
   that does heavy work blocks the page on the web; its docs say so.
10. **A trap stops the module, not the page.** The glue catches
    `WebAssembly.RuntimeError`, marks that module stopped, and throws
    `internal` from it and every later call to it. Other modules keep
    working. This is a documented difference from native, where a panic
    becomes one `internal` error and the module keeps running.
11. **Files go through a WASI shim that Crosstive owns**, in `packages/core`.
    It implements the preview 1 calls the standard library imports for files,
    time, and randomness, with file handles that point at file objects so a
    handle keeps working after a rename. The list is the union of the
    modules' import sections, checked by a test: today `clock_time_get`,
    `environ_get`, `environ_sizes_get`, `fd_close`, `fd_fdstat_get`,
    `fd_filestat_get`, `fd_filestat_set_size`, `fd_prestat_dir_name`,
    `fd_prestat_get`, `fd_read`, `fd_sync`, `fd_write` (stdout and stderr go
    to the console), `path_create_directory`, `path_filestat_get`,
    `path_open`, `path_rename`, `path_unlink_file`, `proc_exit`, and
    `random_get`. The host answers any other import with `ENOSYS`, so a
    module that imports more still loads. The host calls `_initialize` before
    any other export. Guest paths are `/data/crosstive` and
    `/cache/crosstive`, ending in `crosstive` as on native.
12. **Files live in memory and persist to IndexedDB**, one database per app.
    `data_dir` persists; `cache_dir` does not.
    - A change is stored after the call that made it, in the same task, and
      again on `pagehide`. A page that closes before IndexedDB commits can
      lose its last write; native Kv does not. The web column of Kv's docs
      says so.
    - One tab owns the files. The first tab takes a Web Lock for the app; a
      second tab gets `unavailable` from modules that use files, instead of
      silently overwriting the first tab's writes. A page waits up to two
      seconds for the lock, so a reload gets it from the page it replaces.
    - The app asks for persistent storage with `navigator.storage.persist()`,
      and the docs say the browser can still evict it.
13. **Start-up stays internal.** The web entry that `prebuild` writes loads
    every module, waits for the files, and then loads the app module, so
    module-scope calls such as `const theme = Kv.get("theme")` work as on
    native. `requireModule` on the web returns the loaded module. No
    `ready()` is added to the public API, and iOS and Android do not change.
14. **A thin module's web implementation is TypeScript** in
    `modules/<name>/web/index.ts`: one export per member, named as JavaScript
    calls it (`onX` for an event). The generated glue checks it against the
    module interface with `satisfies`, so a missing member fails the type
    check, and the runtime checks arguments and results with the native
    rules, so a wrong value is a `TypeError` or `internal` as on native. An
    implementation may export `start()`, awaited before the app loads, to
    read what the browser reports only asynchronously. Which members a module
    offers on the web comes from the IR's platform list, as it does for iOS
    and Android; a module whose spec leaves out the web gets glue whose
    members throw `unavailable`.
15. **The example runs on the web with `react-native-web`, bundled by
    Metro.** Crosstive owns the web bundling setup it needs: the
    `react-native` alias, `.wasm` as an asset, `index.html`, and a static
    server for checks. This is build tooling, not a dev client.
    `apps/example/scripts/run-web.sh` runs every check in headless Chromium
    through Playwright, reading the same `CrosstiveExample` lines and writing
    the same conformance report. A reload case checks that a stored value
    survives. Metro's web config also turns off its preference for `.native`
    files, which are for iOS and Android.

### Apple TV

16. **tvOS is a registry row, `tvos`, built on react-native-tvos.** React
    Native reports Apple TV as `Platform.OS === "ios"` with `Platform.isTV`;
    Crosstive's platform id is `tvos`, its suffixes `_tvos` and `TVOS`, and
    its Swift condition `os(tvOS)`.
17. **One Apple implementation serves iOS and tvOS.** A thin module keeps one
    Swift implementation in `ios/` and one pod. The generator wraps a member
    that only one of the two has in `#if os(iOS)` or `#if os(tvOS)`, and the
    C++ glue compiles the missing one to `unavailable` as it does for any
    platform the member skips. A thick module's XCFramework gains a tvOS
    device slice and an arm64 simulator slice.
18. **The app opts in with its dependency.** `prebuild` writes `tvos/` only
    when `react-native` in the app's `package.json` is
    `npm:react-native-tvos@<version>`, the release that matches the pin. That
    package builds iOS and Android too, so one app keeps every directory.
    `tvos/` is the iOS template with the Apple TV build settings substituted,
    not a second template. `create` still writes an app on React Native, so a
    new app has no `tvos/`.
19. **tvOS gives an app no persistent storage.** `data_dir` on Apple TV is a
    directory under `Library/Caches`, the only place an app may write, and
    tvOS may clear it. Kv's docs say so.
20. **What Apple TV lacks is `unavailable`.** Device's battery and biometrics,
    Audio's recording, and MediaLibrary are not on tvOS; their specs list the
    platforms that have them, and the conformance suites check that tvOS
    throws or rejects with `unavailable`.

## Evidence

A spike on 2026-12-09 built Kv, Crypto, and the Echo fixture for
`wasm32-wasip1` with the runtime and glue changes above, a hand-written glue
and shim, and ran them in headless Chromium through Playwright:

- Kv's conformance suite passed 7 of 7 with Kv's code unchanged, including
  `compact`, whose `done` fires before the export returns.
- The callback trampolines worked as table indices, and `_initialize` was
  exported by the reactor build.
- A value written and flushed survived a reload. Two tabs each wrote a key;
  after a reload only the second tab's key remained, which is why decision 12
  takes a Web Lock.
- A panic (`Echo.fail(3)`) trapped the Echo instance; every later Echo call
  threw, and Kv in the same page kept working.
- `thread::sleep` (through `poll_oneoff`) and `thread::spawn` trapped, as
  decision 3 expects. `delayedAdd` with 0 ms, which never sleeps, worked.
- The modules' import sections are the list in decision 11; Echo also imports
  `poll_oneoff` for its sleep.
- `crosstive_kv.wasm` is 137 KB in release, 108 KB with `opt-level = "z"`
  and stripped symbols, 43 KB gzipped.
- Per call on an Apple silicon Mac: `Echo.add` 585 ns, `Kv.get` with a
  16-byte value 2,245 ns, `Kv.set` 3,120 ns. On the same suite natively,
  `Kv.get` is 333 ns on the iOS simulator and 1,451 ns on a Pixel 2.

The implementation, on 2026-12-09, ran the example's every check in headless
Chromium: 114 of 114 passed with none blocked, and a reload kept Kv's value.
The Echo fixture's checks that wait or start a thread (`delayedAdd` with a
delay, `tick`) do not run on the web, and its panic check expects the module
to stop. Per call: `Echo.add` 215 ns, `Kv.get` 2,344 ns, `Kv.set` 3,325 ns;
the TypeScript Host fixture's `add` 481 ns.

On 2026-12-12 the example, on react-native-tvos 0.88.1-0, ran every check
on a tvOS 27.0 simulator (Apple TV 4K, 3rd generation): 125 of 125 passed with
none blocked, including the cases that expect `unavailable` for Device's
battery and biometrics, Audio's recording, and MediaLibrary. The same app on
the same React Native passed its earlier counts on an iOS simulator (128 of
130, two blocked by the simulator), a Pixel 2 (131 of 132, one blocked), and
headless Chromium (120 of 120).

## Consequences

- New: a `web` row in `crosstive_ir::PLATFORMS` (its `native_language` field
  is renamed `language`), `lang/web.rs`, `build-rust --platform web`, the
  prebuild web entry and Metro settings, and in `packages/core` the WASI
  shim, the wire codec, the module host, and `index.web.ts`.
- Device's `model` and `authenticate` become iOS and Android only: a browser
  reports no hardware model and has no biometric prompt.
- The Echo fixture's members that wait or start a thread cannot run on the
  web. The example skips those checks there, and the docs of a thick module
  that needs threads say it does not run on the web.
- Calls cost more on the web than through JSI, and the example's benchmark
  reports both.
- Kv on the web is weaker than native in two documented ways: the last write
  before a tab closes, and one tab at a time.

- tvOS adds `tvos/` beside `ios/` in an app on react-native-tvos, an Apple
  TV slice to every thick module's XCFramework, and a `#if os(...)` guard
  around Swift members that only one Apple platform has. Apps on upstream
  React Native are unchanged.
- `prebuild` writes no Apple TV icon or Top Shelf image, and there is no
  Intel tvOS simulator slice because Rust has no such target.

## Alternatives

- **`wasm-bindgen`.** A second seam beside the C ABI and a second generator
  path, and no file system for `std::fs`. Rejected to keep one seam.
- **`wasm32-unknown-unknown`.** No WASI, so Kv would need a second storage
  engine, breaking decision 3.
- **One `.wasm` for the whole app.** The standard library once instead of per
  module, but one panic stops every module, and it needs a generated link
  crate per app. Possible later without changing the C ABI or the glue.
- **A Web Worker with synchronous OPFS files.** Durable synchronous files,
  but every sync member becomes a cross-thread call. Revisit if web
  durability matters more than call cost.
- **A public `ready()`.** Simpler to build, but module-scope calls would
  break on the web only, and the API would grow a web-only step.
- **A separate tvOS directory and pod per module.** Mirrors the platform
  directory rule, but doubles the Swift code of every thin module for a
  platform that shares UIKit and Foundation with iOS. Rejected for one
  implementation with `#if os(...)` guards.
- **A second app template for tvOS.** The react-native-tvos template differs
  from React Native's only in build settings, so `prebuild` substitutes those
  and keeps one template.
