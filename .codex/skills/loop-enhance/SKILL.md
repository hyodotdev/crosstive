---
name: loop-enhance
description: Build apps with Crosstive again and again, each round as a different kind of developer starting from an empty folder, catch everything that stops, misleads, or looks wrong, fix its cause, and repeat until a round finds nothing. Use when the user runs `/loop-enhance` or `$loop-enhance`, asks to go round the framework and improve it, or before every release. Default ten rounds.
---

# Loop Enhance

One round is one developer with one goal: an empty folder, the published docs,
and nothing else. The round builds the app, runs it, looks at it, and ends with
something better in Crosstive. Hyo and the first users should never be the
first to meet a build that fails, an error that does not say what to do, or a
page that is wrong.

`/loop-enhance 20` plays twenty rounds; no number means ten. It authorizes
edits, tests, and docs in the working tree only. Commits, releases, and pull
requests need the user's own words. A public contract change is written down
for Hyo and not made
([Design Gate](../../../knowledge/internal/02-architecture.md#public-contract-design-gate)).
`$upgrade-game-model` is the other pass: once per new model, over versions and
all the code.

## Prepare

- Read `AGENTS.md` and the rules it names for the parts you touch.
- Make one work folder for all rounds on the disk the user's instructions name.
  Read the log of the last run, and give a second run the modules and pages the
  first did not play.
- List the running simulators, emulators, and phones, and use only what the
  user's instructions allow. Stop only what you started.
- Give builds that run at the same time a `TMPDIR` each: release bundles empty
  Metro's cache there.
- Build the Rust libraries once: `bun run build:rust --platform ios --platform android --platform web --android-abi arm64-v8a`.

## One Round

1. **Play.** Do what the docs say, in their order, with the developer's own
   package manager. Round 1 uses npm's latest release; the others use this tree:

   ```bash
   node .codex/skills/loop-enhance/scripts/new-app.mjs <dir> --with pnpm kv device
   ```

   In an app that exists, such as one from Expo, it changes only the Crosstive
   packages.

   Never use what only a maintainer knows. A step the docs do not hold is a
   finding, also when you know the answer.

2. **Look.** Open the app and its pictures on each platform the round names. An
   exit code is a hint; the running app decides.

   | Ask                         | It is wrong when                                                                |
   | --------------------------- | ------------------------------------------------------------------------------- |
   | Did it work the first time? | a step fails, or needs a second try or a clean build                            |
   | Does the error help?        | it does not name the file or key and what to do; a stack trace stands in for it |
   | Is the page true?           | its command, output, sample, or table differs from what happened                |
   | Do the types help?          | a sample does not compile; a wrong call does; a hint shows a generated name     |
   | Does it look right?         | text under a bar or notch, a flash, dark on dark, cut off, or jumping           |
   | Is it the same everywhere?  | iOS, Android, and the web differ and the page does not say so                   |
   | Does it survive?            | a denied permission, no network, a second start, or a rotation breaks it        |
   | How long does it take?      | a wait with nothing on the screen, or one the page does not mention             |

3. **Ask whether it is intended** before an edit that changes behavior or removes
   a fact from a page; see [below](#is-it-intended).
4. **Fix the cause.** Ask which rule let it happen and look for the same thing in
   every module and page. Fix the owner, never the sample. Two fixes that fail
   mean the cause is wrong: stop and trace it.
5. **Prove it.** Repeat the developer's step in a new folder and look again.
6. **Teach it.** Leave a test in the owning crate, package, or audit. A fault no
   check can catch becomes a question in the table above.

Write one line per round in the log, right after it, so that an interrupted run
goes on from there: the developer, what was seen, the cause, the fix, and the
proof. Delete each round's app when it is settled.

A round that finds nothing is a good round. Never invent a finding, restyle
working code, or undo the fix of an earlier round.

## The Developers

After the last one, begin again with other modules.

| Round | Developer                     | Goal                                                                                                |
| ----- | ----------------------------- | --------------------------------------------------------------------------------------------------- |
| 1     | New, npm, latest release      | Create an app, add a module, run it on iOS, Android, and the web                                    |
| 2     | pnpm                          | The same                                                                                            |
| 3     | yarn                          | The same                                                                                            |
| 4     | bun                           | The same                                                                                            |
| 5     | Hasty                         | Typos in `crosstive.json`, missing texts, wrong paths, steps in the wrong order                     |
| 6     | Works in a monorepo           | The app is a workspace package; its dependencies are hoisted                                        |
| 7     | Web only                      | Build, serve, reload, go back, open a deep link, print the console                                  |
| 8     | Builds screens                | Tabs, stacks, modals, typed paths, links from outside, a form with `ui`                             |
| 9     | Keeps data                    | `kv`, `secure-store`, `sqlite`, `file-system`: restart, update, large values                        |
| 10    | Works with pictures and sound | Pick, crop, record, play, and share, with the permission denied first                               |
| 11    | Reaches the user              | Notifications, badges, quick actions, widgets, background tasks                                     |
| 12    | Cares about looks             | Dark mode, also chosen in the app, large text, right to left, rotation, tablet, native views, icons |
| 13    | Brings libraries              | reanimated, gesture-handler, svg, flash-list, one with CocoaPods, own native code                   |
| 14    | Moves from Expo               | The guide, top to bottom                                                                            |
| 15    | Has a React Native app        | The guide, top to bottom                                                                            |
| 16    | Ships                         | Versions, signing, R8, a store bundle, an archive, `updates`                                        |
| 17    | Upgrades                      | From the last release to this tree, with changed settings and a kept build folder                   |
| 18    | Codes with an assistant       | Only `crosstive init`, `llms.txt`, and what the CLI prints as `--json`                              |
| 19    | Is offline or on a slow link  | Every networked module, and a build with full caches                                                |
| 20    | Reads every page              | Each sample in the docs compiles, each command runs, each link opens                                |

## Is It Intended?

Much of what looks odd answers a rule of a platform or an old bug. Look at
`git log -S'<the code>' -- <file>`, the comment, the tests that pin it, the
module's `AGENTS.md`, `knowledge/`, and the page.

| What the search shows                                               | What to do                                                        |
| ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| It contradicts its own page or how the platform works, or breaks it | Fix it                                                            |
| It was decided, and the reason holds                                | Leave it, and write the reason beside it if it was hard to find   |
| It was decided, and the reason is gone                              | Run the case it was made for without it, then fix it, or ask      |
| `AGENTS.md` or an ADR forbids the change                            | Leave it, and ask Hyo with the proof                              |
| Nothing says why                                                    | Leave it, and ask Hyo: what you saw, the change, what could break |

A test that fails after a fix is a sign of intent. Change what it expects only
when a page or the platform proves it wrong, and name it in the report.

## Stop

All rounds are played, the last one lists nothing to fix, and nothing changed
after it. A later change needs one more round for what it touches. Have a fresh
reviewer, a subagent where the host has one, read the whole diff without your
reasons, and answer each behavior or fact it removes or narrows. Then run
`$verify-all` and report, in the user's language: what each round found, what
became better with pictures, the contract changes waiting for Hyo, and every
`BLOCKED (unverified)` item. Real sign-ins, paid services, and store uploads are
blocked unless Hyo gives access. Never call a round played when its app was not
opened.
