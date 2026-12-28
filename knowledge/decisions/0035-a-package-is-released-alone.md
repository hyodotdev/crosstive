# 0035: A module or a library can be released alone

## Status

Accepted on 2026-12-28. Hyo chose it over collecting small fixes into whole releases:
a fix to one module should not touch the others. It replaces the parts of
[ADR 0016](0016-one-release-version.md) that release everything together.

## Context

Under ADR 0016 a fix to `audio` published all 98 packages. That took about an hour of
builds, gave every app a new version of modules that had not changed, and put each of
them at risk for a fix none of them needed.

ADR 0016 had a reason: a module holds native code generated for one runtime, so two
versions of the two may not compile together, or may misread data. Whatever replaces it
must not let an app run a pair that nobody has.

## Decision

1. **`node scripts/release.mjs bump --only audio`** releases the modules and libraries it
   names, at the next patch version, and nothing else. `--bump` releases everything, as
   before.
2. **A package names the one runtime it was built for.** Its `crosstive` peer dependency
   stays an exact version. `@crosstive/audio` 0.2.6 that needs `crosstive` 0.2.5 is a fix
   for apps on 0.2.5, and there is no range that lets in a pair nobody ran.
3. **The script refuses a package whose foundation moved.** When the runtime, the code
   generator, `packages/core`, or the Rust toolchain differ from the tag of the runtime
   that is out, the package would be built on something no app has. The same holds for the
   CLI when the module's `crosstive-module.json` changed, and for a module that is new. Then
   everything is released, or the fix is made on a branch from that tag.
4. **All releases share one count of versions.** Each takes the next number above every
   package in the tree. So `v<version>` still names one release, a card has one version, and
   a whole release brings every package back to one number.
5. **`crosstive add` finds the version.** It asks the npm registry for the newest version of
   each package that names the app's `crosstive`, and `create` does so for the router.
   Without an answer it takes the version released with `crosstive`, keeps a later patch
   the app has, and says that a fix may be missing.
6. **A library follows a module it names.** `@crosstive/ui` names `@crosstive/haptics`
   exactly, so releasing `haptics` releases `ui` too.

## Evidence

A module in npm's registry already names one exact runtime, so `doctor` of any CLI since
0.1.0 accepts a package released alone. `scripts/release.test.mjs` runs a release alone, a second
one, and a whole one after them, and each refusal of point 3 on a real Git repository.

## Consequences

- A fix to one module publishes one package, and an app that takes it changes one package.
- App developers still choose modules, not versions. The versions in `package.json` can
  now differ in the last number, and `doctor` decides whether they fit.
- `add` and `create` use the network.
- A change to the runtime still releases everything.

## Alternatives

- **Whole releases only, less often.** No new rule, but an urgent fix still moves every
  package.
- **A peer range such as `~0.2.0`.** npm would pick the newest patch by itself. It would
  also allow every pair of patches, and testing those grows with each release.
- **A table of versions on the docs site.** One more file to publish, and to be out of date;
  the registry already holds the answer.
