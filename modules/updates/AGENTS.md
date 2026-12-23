# Updates Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Updates.

- **The CLI writes what the module reads.** `crates/crosstive-cli/src/commands/updates.rs`
  writes the signed text, its place on the host, and the files;
  `runtime_id.rs` names the native code. Installed apps read them for years: only add
  optional fields, and never change a path.
- **`UpdateStore` has the same rules in Swift and Kotlin**; change both together. Its
  `state.json` outlives an update of the app too.
- **An update is on trial** until its first screen stayed for ten seconds. Only an app
  that ends while someone looks at it fails the trial, not JavaScript that starts again in
  the same process. Leaving the app ends the trial without a result, and the next start
  begins a new one.
- **The bundle is chosen before any JavaScript**, so the module starts at launch and gives
  the runtime a function: `JavaScriptBundle.chooser`. A debug build never calls it.
- **On iOS the files have no data protection**: a push or a place can start the app before
  the first unlock after a restart, and a state it cannot read would be lost. They hold
  what the host shows to everyone.
- **Nothing runs unchecked**: the signature first, then the SHA-256 of every file, then
  the rename that makes the update complete.
- **Verify** with a release build and a host on the Mac: an update, one that throws at
  its start, one with a changed byte, one signed with another key, `--built-in`, and an
  app with a higher version than the update.
