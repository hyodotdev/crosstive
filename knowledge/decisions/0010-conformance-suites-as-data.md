# 0010: Module behavior is a JSON suite that every runner reads

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

The brief requires each module's behavior to be defined as data (input,
expected result, expected error code) and the same definition to run as Rust
tests, on the iOS simulator, and on Android. It also requires a report that
names the suite, runtime, and spec versions.

Two things make a single definition hard: values such as bytes and 64-bit
integers have no JSON form, and some behavior depends on the device, such as
an enrolled fingerprint or a battery level that changes.

## Decision

- **One JSON file per module** in `packages/conformance/suites/`. A case is a
  list of steps; a step calls a member or waits for an event and states the
  result, the error code, or neither. The format is documented in
  [`packages/conformance/README.md`](../../packages/conformance/README.md).
- **Values have the shape JavaScript sees**: camelCase record keys, kebab-case
  enum values and error codes. Bytes are `{"$bytes": hex}` and 64-bit integers
  `{"$bigint": decimal}`. A result is compared with a pattern: an equal value,
  or `$type`, `$unordered`, or `$oneOf`.
- **Two runners read the same files.** The TypeScript runner calls the
  module's exported object, so it covers the whole path from JavaScript on a
  device. The Rust runner calls a rust-kind implementation through a
  hand-written mapping from member name to method, so it runs in `cargo test`
  with no device.
- **A case states what it needs from the device** in `needs`. The host that
  starts the run says what it arranges. A case whose need is not arranged is
  reported as `blocked`, which is neither a pass nor a failure.
- **A case can be limited to platforms** with `platforms`; elsewhere it does
  not exist.
- **The report** is built from the device log by
  `packages/conformance/scripts/report.mjs` and carries `suiteVersion` (the
  version of `@crosstive/conformance`), `runtimeVersion` and `specVersion`
  (`crosstive-versions.json`), and each module's version.

## Evidence

- The suites of `Kv` and `Crypto` pass in `cargo test` against the Rust
  implementations, and a fake in-memory `Kv` written in TypeScript passes the
  `Kv` suite in `bun test`.
- Release builds of `apps/example` ran the three suites on 2026-12-07. A row
  is one run; no case failed.

| Device                                           | Passed | Blocked                                      |
| ------------------------------------------------ | -----: | -------------------------------------------- |
| Pixel 2, Android 11, `arm64-v8a`                 |     19 | `biometric-match`                            |
| Pixel 2, Android 11, `armeabi-v7a`               |     19 | `biometric-match`                            |
| Android 14 emulator, arm64, fingerprint enrolled |     19 | `biometric-none-enrolled`                    |
| iOS 26.5 simulator, face enrolled                |     18 | `battery-changes`, `biometric-none-enrolled` |
| iOS 26.5 simulator, `BIOMETRICS=none`            |     18 | `battery-changes`, `biometric-match`         |

- Across those runs every case passed at least once on each platform, except
  the `batteryChanged` event on iOS: the simulator reports no battery.
- `Device.authenticate` returning `false` was checked by hand in the example
  app: Back on the Android emulator's prompt, and Cancel after a face that
  does not match on the iOS simulator.
- `Kv` kept its values across an app restart on both platforms.

Nanoseconds per call from the same release builds, the median of five rounds:

| Case                          | Pixel 2 `arm64-v8a` | Android 14 emulator | iOS 26.5 simulator |
| ----------------------------- | ------------------: | ------------------: | -----------------: |
| `Kv.set`, 16-byte value       |               3,766 |                 972 |              6,150 |
| `Kv.get`, 16-byte value       |               1,448 |                 448 |                347 |
| `Crypto.digest` SHA-256, 1 KB |               4,349 |               1,020 |              1,008 |
| `Crypto.randomBytes(32)`      |               7,976 |                 624 |                642 |

The emulator and the simulator ran on an Apple M1 Pro host.

### Limits of this evidence

- The Rust runner supports call steps only. No rust-kind module has an event
  yet.
- Errors that need a damaged file or a failing system call (`Kv` `io` and
  `corrupted`, `Crypto` `random-unavailable`) are outside the suites and are
  covered by the modules' own tests where a test can cause them.
- No case covers `Device.authenticate` returning `false`: no script can
  decline the prompt on iOS, so it stays a check by hand.
- No physical iOS device ran the suites, so the `batteryChanged` event has
  not run on iOS.
- `Kv` was measured once per device against `react-native-mmkv` 4.3.2, in a
  throwaway release app outside this repository (20,000 calls a round, median
  of five rounds). Reads are within 1.4x: a 16-byte `get` took 0.32 µs against
  0.24 µs on the iOS simulator and 1.3 µs against 1.1 µs on a Pixel 2. A
  16-byte `set` took 6.3 µs against 0.45 µs on the simulator, because `Kv`
  makes one `write` call per `set` and MMKV writes to mapped memory; on the
  Pixel 2 the same `set` took 3.6 µs against 8.0 µs. MMKV is not a dependency
  of this repository.

## Consequences

- A new member needs a step, or `audit:parity` fails.
- The mapping in each `rust/tests/conformance.rs` repeats the JavaScript
  names of record fields and error codes by hand. A wrong name there fails
  that test; it cannot reach an app.
- Device runs are started by the shell scripts in `apps/example/scripts`,
  which read the app's log. [0004](0004-e2e-tool.md) proposes Maestro for
  device flows; no flow needs it yet, and the scripts stay until one does.

## Alternatives

- **Generate the Rust mapping from the IR.** Removes the hand-written names
  and adds a generator plugin and a public surface for one test per module.
- **Suites in TypeScript.** Native values with no encoding, and no way to run
  them in `cargo test`.
- **Skip cases a device cannot arrange.** Reads as a pass; `blocked` keeps the
  gap visible.
