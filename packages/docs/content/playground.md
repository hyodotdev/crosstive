---
title: Playground
description: The example app, running in your browser. Pick a sample, use it, and read its code beside it.
---

## What you are running

This is the web build of
[`apps/example`](https://github.com/hyodotdev/crosstive/tree/main/apps/example),
the app that checks every official module. The same code runs on iOS, Android,
and Apple TV.

What you type or record stays in this browser: notes are in its IndexedDB, and
a recording lasts until the page closes. The browser asks before a sample uses
the microphone.

Some samples need a device, because their modules wrap something a browser
does not have or Crosstive does not offer there yet.
[Where each module works](/modules#platforms) lists all of them.

## Run it on a device

In a clone of the repository, with the
[requirements](/getting-started#before-you-start) installed:

```bash
bun install
bun install --cwd apps/example
bun run build:rust
bun run crosstive run ios --root apps/example
```

To start an app of your own instead, [create one](/getting-started).
