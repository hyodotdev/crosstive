---
title: Playground
description: The example app, running in your browser. Pick a sample, use it, and read its code beside it.
---

## What you are running

This is the web build of
[`apps/example`](https://github.com/hyodotdev/crosstive/tree/main/apps/example),
the app that checks every official module. The same code runs on iOS, Android,
and Apple TV.

What you type, record, or add stays in this browser: notes, files, and
databases are in its storage, and a recording lasts until the page closes. The browser asks
before a sample uses the microphone, the camera, your position, or the clipboard.

Every official module is in a sample, and its page links to it. The samples
under **Needs a device** show their code here and run on a phone, because
their modules wrap something a browser does not have or Crosstive does not
offer there yet. [Where each module works](/modules#platforms) lists all of
them.

The example has no accounts of its own: its sign-in keys are placeholders, it
has no Firebase project, and its ads are Google's test ads. Those samples say
so on the screen.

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
