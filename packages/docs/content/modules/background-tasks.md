---
title: BackgroundTasks
description: Runs JavaScript in the background from time to time, also after the app was closed, implemented in Swift with BackgroundTasks and in Kotlin with WorkManager.
generated: api background-tasks
---

```bash
npx crosstive add background-tasks
```

Say what to do when a run starts, in a file `index.js` imports:

```ts title="background.ts"
import { BackgroundTasks } from "@crosstive/background-tasks";

BackgroundTasks.onStarted(async ({ id, name }) => {
  try {
    if (name === "sync-notes") await syncNotes();
  } finally {
    BackgroundTasks.finish(id); // always, so the device can sleep again
  }
});

async function syncNotes() {
  await fetch("https://example.com/notes/sync", { method: "POST" });
}
```

```js title="index.js"
import "./background";
```

Then schedule it, at every start of the app:

```ts
import { BackgroundTasks } from "@crosstive/background-tasks";

await BackgroundTasks.schedule("sync-notes", { everyMinutes: 60 });
```

From then on the system starts the app without a screen, at most once an hour
and when it suits the battery, runs `index.js`, and reports the run to
`onStarted`.

## Setup

Build the app again after adding the module: `npm run ios` or
`npm run android`. The build adds what iOS asks for to `Info.plist`, the
`fetch` and `processing` background modes and two task identifiers, next to the
background modes the app sets itself. Android needs no permission.

An app whose native projects you maintain by hand copies `AppDelegate.swift`,
`SceneDelegate.swift`, and the `Info.plist` entries from a new app: iOS starts
JavaScript without a screen only when the app does.

## When a task runs

The system decides, to save battery. `everyMinutes` is the shortest time
between two runs, never a promise:

| Option          | iOS                                                                       | Android                                   |
| --------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| `everyMinutes`  | Often much later: iOS learns when the user opens the app and runs before. | Close to it, and later in battery saving. |
| `needsNetwork`  | Kept only together with `needsCharging`.                                  | Waits for a connection.                   |
| `needsCharging` | Waits for the charger, and mostly for the night.                          | Waits for the charger.                    |
| Time for a run  | About 30 seconds, or minutes with `needsCharging`.                        | 10 minutes.                               |

- **The first run** is one interval after `schedule`.
- **Calling `schedule` again** with the same options changes nothing, so call it
  at every start. Other options replace the ones before.
- **On iOS, tasks with `needsCharging` run together.** When one of them needs the
  network, all of them wait for it.
- **`cancel` during a run** of the task ends that run on Android, which reports `onExpiring`. On iOS the
  run goes on. Finish the work first, then cancel.
- **After a restart of the device** the tasks go on.
- **The user can stop it.** Swiping the app away in the iOS app switcher ends
  its background work until the next launch, and so does "Force stop" in
  Android's settings.

`permission()` tells whether the user turned background work off for the app, in
Background App Refresh on iOS or in the battery settings on Android:

```ts
if ((await BackgroundTasks.permission()) === "denied") {
  // Tell the user that notes sync only while the app is open.
}
```

## Finishing in time

End every run with `finish`. Without it the system waits until the time is
over, and iOS starts the app less often.

`onExpiring` reports that the time is over while a run is not finished. Stop
there, and keep what is done:

```ts
import { BackgroundTasks } from "@crosstive/background-tasks";

const uploads = new Map<string, AbortController>();

BackgroundTasks.onStarted(async ({ id }) => {
  const upload = new AbortController();
  uploads.set(id, upload);
  try {
    await fetch("https://example.com/upload", { signal: upload.signal });
  } catch {
    // Stopped or offline: the next run tries again.
  } finally {
    uploads.delete(id);
    BackgroundTasks.finish(id);
  }
});

BackgroundTasks.onExpiring(({ id }) => uploads.get(id)?.abort());
```

## Trying it out

`runNow` runs a scheduled task at once, while the app is open, on a simulator
too. Every call starts a run, also while another goes on:

```ts
await BackgroundTasks.runNow("sync-notes");
```

To see a run in a closed app:

- **Android:** schedule the task with `everyMinutes: 15`, leave the app, and
  look 15 minutes later. When the system still waits, find the number of the
  job, such as `3` in `JOB #u0a123/3`, and force it. A job that is not due yet
  does not run.

  ```bash
  adb shell dumpsys jobscheduler | grep com.example.app
  adb shell cmd jobscheduler run -f com.example.app 3
  ```

- **iOS**, on a device, since a simulator runs no background tasks: open the app
  from Xcode, pause it, and enter this in the debugger. Continue the app to see
  the run.

  ```text
  e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"crosstive.background-refresh"]
  ```

  A task with `needsCharging` has the identifier
  `crosstive.background-processing`. Only tasks that are due run.

## What works without a screen

`index.js` runs as always, but a component may never mount, so neither listen nor
schedule only in one. Modules, `fetch`, and timers work. What needs a screen, such as a
permission prompt or a picker, rejects.

Keep `index.js` and the files it imports light, since each start in the
background runs them.

### Before the first unlock

After an iPhone restarts, iOS can start the app before the user unlocked the phone
once. The app's files are closed until then: [Kv](/modules/kv),
[Sqlite](/modules/sqlite), [FileSystem](/modules/file-system), and
[SecureStore](/modules/secure-store) fail, and nothing they hold is lost. Catch the
error, and do the work at the next run. Android starts the app only after the
unlock.

## Errors

| Code            | When                                                                          |
| --------------- | ----------------------------------------------------------------------------- |
| `invalid-input` | The name is empty, or `everyMinutes` is under `15`. `message` says which one. |
| `not-found`     | `runNow` with a name that is not scheduled.                                   |
| `failed`        | The system refused the task. `message` says what it reported.                 |
| `unavailable`   | Every member on Apple TV and the web.                                         |

## Coming from Expo

- `defineTask` and `registerTaskAsync` become `onStarted` and `schedule`. One
  listener gets every task, by `name`.
- A task ends with `finish(id)` in place of a returned
  `BackgroundTaskResult`.
- `minimumInterval` is `everyMinutes`.
- `triggerTaskWorkerForTestingAsync` is `runNow`, which works in release builds
  too.
- The build sets the background modes, so there is no config plugin.
