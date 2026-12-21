# @crosstive/conformance

The behavior of every official module, written as data, and the runners that
check an implementation against it. The same suite runs as a Rust test, on the
iOS simulator, and on an Android device.

**Owner:** `packages/conformance`. **Status:** first version, not published. The
suite format is [ADR 0010](../../knowledge/decisions/0010-conformance-suites-as-data.md).

## Layout

| Path                   | Contents                                                            |
| ---------------------- | ------------------------------------------------------------------- |
| `suites/<module>.json` | The behavior of one module: cases, each a list of steps             |
| `src/`                 | TypeScript runner; `apps/example` runs it on a device               |
| `rust/`                | `crosstive-conformance`: runs a suite against a Rust implementation |
| `scripts/report.mjs`   | Turns a device log into a report                                    |

## Suites

```json
{
  "module": "Kv",
  "cases": [
    {
      "name": "remove reports whether a value was removed",
      "steps": [
        { "call": "clear" },
        { "call": "set", "args": ["a", "1"] },
        { "call": "remove", "args": ["a"], "returns": true },
        { "call": "remove", "args": ["a"], "returns": false }
      ]
    }
  ]
}
```

A step is one of:

| Step                                               | Passes when                                           |
| -------------------------------------------------- | ----------------------------------------------------- |
| `{"call", "args"?}`                                | The member returns                                    |
| `{"call", "args"?, "returns": pattern}`            | The result matches the pattern                        |
| `{"call", "args"?, "throws": {"code", ...fields}}` | It throws an error with that code and matching fields |
| `{"event", "within": ms, "emits": pattern}`        | A listener receives a matching event within the time  |
| `{"wait": ms}`                                     | Always; the case pauses, so a recording gets a length |

A call step with `"saves": "name"` keeps its result for the later steps of
its case, which pass it, or one of its fields, as an argument:
`{"$saved": "name"}` or `{"$saved": "name.field"}`. A case that records a file
and then plays it reads the file's URI this way.

`call` and `event` name the member as TypeScript spells it. Values have the
shape JavaScript sees. Bytes and 64-bit integers have no JSON form, so they
are written as objects:

| Pattern                                | Matches                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| any JSON value                         | An equal value; an object must have the same keys                                   |
| `{"$bytes": "ab01"}`                   | An `ArrayBuffer` with these bytes; also an argument                                 |
| `{"$bytes": "ab01", "as": "DataView"}` | Argument only: a `Uint8Array`, `Uint16Array`, `Float32Array`, or `DataView` of them |
| `{"$bigint": "18446744073709551615"}`  | A `bigint`; also an argument                                                        |
| `{"$type": "string"}`                  | Any `string`, `number`, `boolean`, `bigint`, or `bytes`; `"length"` narrows `bytes` |
| `{"$unordered": [...]}`                | An array with these elements in any order                                           |
| `{"$oneOf": [...]}`                    | A value that matches any of the patterns                                            |

A case can be limited with two fields:

- `"platforms": ["ios"]`: the case applies to these platforms only. On another
  platform it does not exist.
- `"needs": ["biometric-match"]`: the case needs the device in a state that
  the host must arrange. A host that does not arrange it reports the case as
  **blocked**, never as passed.

| Need                      | The host arranges                                         |
| ------------------------- | --------------------------------------------------------- |
| `apple-account`           | An Apple account is signed in, and the user accepts       |
| `battery-changes`         | The battery level changes while the case runs             |
| `biometric-match`         | A biometric is enrolled and matches when the prompt shows |
| `biometric-none-enrolled` | The device has a biometric sensor and nothing enrolled    |
| `google-account`          | The Google client IDs are set, and a person signs in      |
| `kakao-account`           | The Kakao app key is set, and a person signs in           |
| `kakao-app-key`           | The Kakao app key is set                                  |
| `kakao-app-key-missing`   | The app sets no Kakao app key                             |
| `kakao-shipping-address`  | The Kakao account has a default shipping address          |
| `location`                | The app may read the location, and the device has one     |
| `microphone`              | The app may record from a microphone                      |
| `naver-account`           | The Naver client ID is set, and a person signs in         |
| `naver-client-id`         | The Naver client ID is set                                |
| `photo-choice`            | The user chooses a photo, and accepts the crop            |
| `photos`                  | The app may read the photos, and the library has one      |
| `play-update`             | Google Play installed the app and has a newer version     |
| `recording-interruption`  | A call or similar ends the recording while the case runs  |
| `tracking-answer`         | The user answers the tracking prompt                      |
| `video`                   | `values.video` is the URI of a short video                |
| `video-compression`       | The host starts compressing `values.video` in `onStart`   |

A host that acts during a case, such as by placing a call, passes `onStart`,
which receives each case before it runs. `values` gives every case named values
it reads with `$saved`, such as `broken-sound`, the URI of that sound.

## Running A Suite

- **Rust:** a rust-kind module has `rust/tests/conformance.rs`, which maps each
  member name to a call on the implementation and passes it to
  `crosstive_conformance::run`. `cargo test` runs it.
- **Device:** `apps/example` calls `runSuite(suite, module, host)` for each
  module. Run it with `bun run check:ios` or `bun run check:android` in
  [`apps/example`](../../apps/example/README.md).

The Rust runner skips cases with `needs` and supports `call` steps only.

## Reports

With `CROSSTIVE_REPORT_DIR` set, a device run writes
`conformance-<platform>.json`: every case with `pass`, `fail`, or `blocked`,
the device, and the versions it verified: `suiteVersion` (this package),
`runtimeVersion` and `specVersion` (`crosstive-versions.json`), and each
module's version. A result without those versions is not accepted as
conformance.

## Adding A Module

1. Write `suites/<module>.json` with at least one step per member, and export
   it from `src/suites.ts`.
2. For a rust-kind module, add `rust/tests/conformance.rs`.
3. Run the suite in `apps/example/src/conformance.ts`.

`bun run audit:parity` fails for a member with no step.
