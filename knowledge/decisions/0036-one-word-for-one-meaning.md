# 0036: One word for one meaning in every module

## Status

Accepted on 2026-12-29. Hyo asked to unify every name that differs between modules, and to
do it before 1.0.

## Context

The modules were written one after another, and each named things for itself. An app that
asked for the microphone, the calendar, and tracking called `requestRecordingPermission`,
`requestPermission`, and `request`. "The app is not on screen" had five error codes. A
length was in seconds in `audio` and in milliseconds in `video-thumbnails`, so a developer
had to look up each call, and a wrong guess compiled.

A name can change only while versions start with 0. Every release makes the change
more expensive for the apps that exist.

## Decision

1. **One list of words**, in
   [Naming Conventions](../internal/01-naming-conventions.md#one-word-for-one-meaning):
   for permissions, errors, time, sizes, and booleans. A module takes a word from it and
   adds one of its own only for a meaning that is not there.
2. **Milliseconds everywhere**, as `Date.now()` and `setTimeout`. A moment ends in `_at`, a
   length in `_ms`.
3. **A member or field of one platform says so** in its name, also inside a record that
   every platform reads.
4. **The user closing a sheet is an answer.** It returns `None`, and is never an error.
5. **`bun run audit:parity` refuses the other words**, so the list holds without anyone
   remembering it.
6. **All at once, in 0.3, with no old names beside the new ones.** One guide lists every
   change.

## Evidence

The audit found 128 members, fields, and codes in 0.2.6 that break the list, and none now.
A comparison of the two API snapshots of every module shows no change that the
[guide](../../packages/docs/content/guides/upgrading-0-3.md) leaves out.

## Consequences

- An app that upgrades changes names in one go. TypeScript finds them, apart from the four
  calls the guide names first.
- A server that updates live activities by push sends the new names.
- What the modules stored on a device stays readable: only the API changed.
- A new module has fewer names to decide, and its review fewer to discuss.

## Alternatives

- **Keep the old names as deprecated ones for a while.** Two ways to say everything, in the
  spec, four languages, and the docs, and values in seconds beside values in milliseconds.
- **Unify a few modules in each release.** Every release would break apps, and the rules would
  hold nowhere until the last one.
- **A tool that rewrites an app's code.** TypeScript already points at each place, and the
  numbers next to them need a person.
