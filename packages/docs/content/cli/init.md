---
title: crosstive init
description: Print a Markdown brief that tells an AI coding agent how to work with Crosstive.
generated: flags init
---

```bash
npx crosstive init --role app
```

Prints a brief to stdout: the commands to run, the rules to follow, and how
to read results. It creates no file. An app from
[`crosstive create`](/cli/create) has an `AGENTS.md` that tells an agent to
run this command, so there is nothing to set up. In another app, redirect the
output to wherever your agent reads instructions:

```bash
npx crosstive init --role app >> AGENTS.md
```

| Role            | For an agent that                                     |
| --------------- | ----------------------------------------------------- |
| `app`           | Builds a React Native app that uses Crosstive modules |
| `module-author` | Writes or changes a Crosstive module                  |

The brief comes from the installed CLI, so it describes the commands that
version has. Print it again after an upgrade.

The site also serves [`/llms.txt`](/llms.txt), an index of these pages, and
[`/llms-full.txt`](/llms-full.txt), their full text.
[Build with an AI assistant](/guides/ai-assistants) has a request to start
from.
