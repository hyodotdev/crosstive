# crosstive-runtime

Runtime behind generated Rust bindings: the C ABI helpers, the wire format, async, and events.

**Owner:** `crates/crosstive-runtime`. **Status:** built. Module authors use
it through the `crosstive` crate.

| Module | Contents                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------- |
| `abi`  | Status codes, buffer ownership, panic capture, and the thread pool that runs `async fn` members |
| `wire` | The internal binary format compound values cross the C ABI in; its layout is documented there   |
| root   | `Create`, `Context`, `Emitter`, and `Subscription`, which the `crosstive` crate re-exports      |

**Threading.** A sync member runs on the thread that called it, the JS thread.
An `async fn` member runs to completion on one worker of a pool of 2 to 8
threads, so its future does not need to be `Send`. An `Emitter` can emit from
any thread. A panic in a member is caught and reported to JavaScript as a
`CrosstiveError` with code `internal`.

The design and its measured cost are in
[ADR 0008](../../knowledge/decisions/0008-wire-format-below-the-c-abi.md).
