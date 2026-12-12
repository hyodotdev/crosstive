# 0004: Maestro drives device end-to-end runs

## Status

Accepted. Approved by Hyo on 2026-12-08.

## Context

Conformance behaviors and example-app flows have to run on an iOS simulator and
an Android emulator, locally and on a build machine. The candidates are Maestro and
Detox.

## Decision

Use Maestro. Flows live with the app they drive (`apps/example/.maestro/`), and
`packages/conformance` owns the runner that launches them and collects the
report.

## Evidence

- Maestro drives the installed app from outside. It needs no test code linked
  into the app, so the release binary under test is the one users would get.
  Detox adds a native test target and a gray-box runtime to the app.
- One YAML flow runs on both platforms. Detox needs a build configuration per
  platform.
- The Stage 0 spike already reports through app logs and screenshots, which is
  the black-box shape Maestro uses.

The Stage 0 spike did not run a Maestro flow: it needs no user input, so its
evidence is captured from device logs. Maestro 2.6.1 is installed on the
development machine; its behavior on a build machine is unverified.

## As Built

The example app's checks need no user input: started by a check script, the
app runs every conformance suite and writes the results to the device log. `apps/example`'s
`check:ios` and `check:android` scripts install the Release build, launch it,
and read that report. No Maestro flow exists yet; this decision applies to the first flow
that has to tap or type.

## Consequences

- Conformance results reach the runner through an in-app report (logs or a
  results screen), not through an in-process test API.
- Timing-sensitive assertions belong in conformance behaviors that run inside
  the app, because Maestro synchronizes on the view hierarchy only.

## Alternatives

- **Detox:** better synchronization with React Native internals, at the cost of
  test code inside the app and a larger CI setup.
