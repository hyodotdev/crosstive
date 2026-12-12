# CLI binary packages

`targets.json` is the list of machines the `crosstive` command is prebuilt
for. Each row becomes one npm package, `@crosstive/cli-<os>-<arch>`, that
carries the binary built from `crates/crosstive-cli`, so `npx crosstive` runs
with no Rust toolchain.

**Owner:** `packages/cli-binaries`. **Status:** built for every target and
published to npm with each release.

| Field        | Meaning                                                                 |
| ------------ | ----------------------------------------------------------------------- |
| `name`       | `<os>-<arch>` as Node reports them (`process.platform`, `process.arch`) |
| `label`      | The target in words, for the package description                        |
| `rustTarget` | The Rust target triple the binary is built for                          |
| `os`, `cpu`  | The package's `os` and `cpu` fields: a package manager skips the rest   |

No `package.json` is checked in for the binary packages.
`scripts/pack-npm.mjs` writes each one at the `crosstive` version from
`crosstive-versions.json`, next to its binary, and packs it:

```bash
node scripts/pack-npm.mjs --out <dir>                      # this machine's target
node scripts/pack-npm.mjs --out <dir> --target linux-x64   # another; repeatable
```

The launcher in [`packages/core`](../core/README.md#the-launcher) picks the
package for the running machine. To add a target, add its row here and its
package to `optionalDependencies` in `packages/core/package.json`; the pack
script fails when the two disagree.
