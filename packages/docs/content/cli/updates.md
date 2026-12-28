---
title: crosstive updates
description: Make the key, the files, and the runtime ID of the updates that installed apps get without a store release.
generated: flags updates key, flags updates export, flags updates runtime
---

```bash
npx crosstive updates key
npx crosstive updates export ios android --message "Fixes the checkout"
npx crosstive updates runtime ios
```

These commands make updates for the [`Updates`](/modules/updates) module, whose page
walks through an update from the key to the phone.

## `updates key`

Writes `crosstive-updates.key`, the private key, once, and lists it in `.gitignore`.
Prints the public key with the entry for `crosstive.json`. Run again, it changes nothing
and prints the same key.

## `updates export`

For each platform:

1. Bundles the JavaScript and the images as a release build does, and compiles the
   JavaScript with the Hermes that React Native brings.
2. Adds the files to `build/updates/files/`, each named by its SHA-256.
3. Writes `build/updates/<channel>/<platform>-<runtime>.json`: the list of files, signed
   with the private key.
4. Writes the source map to `build/updates-source-maps/<platform>-<id>.map`.

The private key comes from `$CROSSTIVE_UPDATES_KEY` when that variable is set, else from
`crosstive-updates.key`. Upload everything in `build/updates/` to the address of
`updates.url`.

## `updates runtime`

Prints the ID of the app's native code on a platform. An update runs only on an app with
the same ID, which is in `Updates.running()?.runtime` there.

The ID changes with:

- the native project a build writes, from the template, `crosstive.json`, and your
  modules
- the version of any package with native code, React Native among them
- the files in `native/`

It does not change with the version of the app, its PNG files, or `updates` itself. With
`--json`, `parts` lists everything the ID is made of. Compare two such lists to see why
an ID changed.

A package counts with its version only. When you change the native code of one that your
app links from a folder, raise its version, and release a new build in the store after you
patch one in `node_modules`: the ID does not change then.

## When a step fails

- `crosstive.json` has no `updates`, or `@crosstive/updates` is not installed:
  `CONFIG_INVALID`.
- The private key is missing, or does not belong to `updates.publicKey`: `UPDATES_KEY`.
- The native code is not the one `--runtime` names: `UPDATES_RUNTIME`. Nothing is
  written.
- Metro or Hermes failed: `COMMAND_FAILED`. The tool's own output, printed above the
  error, says why.

## What it does not do

- It uploads nothing and deletes nothing; [Codemagic](/guides/codemagic) can do the upload. Files of earlier exports stay in
  `build/updates/`.
- It does not build the native app. [`build`](/cli/build) does, and a store release brings
  it to people.

## Output

`updates export --json` returns the directory, the channel, and each update:

```json
{
  "ok": true,
  "data": {
    "output": "build/updates",
    "channel": "production",
    "updates": [
      {
        "platform": "ios",
        "id": "5f0c1e6d93a7b248",
        "runtime": "8c1f0a52be79d364",
        "files": 42,
        "sizeBytes": 5120394
      }
    ]
  }
}
```
