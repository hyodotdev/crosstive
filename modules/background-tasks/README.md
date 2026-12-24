# @crosstive/background-tasks

Runs JavaScript in the background from time to time, also after the app was
closed. Implemented in Swift with BackgroundTasks and in Kotlin with
WorkManager.

**Works on:** iOS, Android.

```ts
import { BackgroundTasks } from "@crosstive/background-tasks";

// In a file that index.js imports: no screen may exist in the background.
BackgroundTasks.onStarted(async ({ id, name }) => {
  try {
    if (name === "sync-notes") await fetch("https://example.com/notes/sync");
  } finally {
    BackgroundTasks.finish(id);
  }
});

// At every start of the app.
await BackgroundTasks.schedule("sync-notes", { everyMinutes: 60 });
```

The system chooses the moment, to save battery: `everyMinutes` is the shortest
time between two runs.

## Install

```bash
npx crosstive add background-tasks
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

When tasks run, how to try them out, and what works without a screen are in the
[documentation](https://crosstive.hyo.dev/modules/background-tasks). Every
member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/background-tasks/generated/reference.md),
which is generated from the module's Rust spec.
