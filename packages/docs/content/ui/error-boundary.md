---
title: ErrorBoundary
description: Keeps an error in one part of a screen from taking down the whole app.
generated: ui ErrorBoundary, props ErrorBoundary
---

## Try again

An error stays until the boundary mounts again. Give it a new `key` to clear it.

## What it does not catch

It catches errors while components render. An error in an event handler or
after an `await` does not reach it: use `try` and `catch` there. To send errors
to a server, use [`@crosstive/diagnostics`](/modules/diagnostics).
