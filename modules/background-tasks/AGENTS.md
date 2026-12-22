# BackgroundTasks Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to BackgroundTasks.

- **iOS registers its handlers at launch** and ends the app when one is
  registered twice or late, so the module sets `startsAtLaunch`.
- **iOS allows one waiting refresh request**, so all tasks share two
  identifiers: `crosstive.background-refresh`, and
  `crosstive.background-processing` for tasks that need the charger. The plans
  and their due times are kept in `UserDefaults`; a run starts every task of its
  kind that is due.
- **JavaScript without a screen** comes from the runtime:
  `AppEvents.shared.startJavaScript()` and `Crosstive.withJavaScript`
  ([ADR 0029](../../knowledge/decisions/0029-javascript-runs-without-a-screen.md)).
- **A listener gets every run that is not finished**, also one from before it:
  the run is what started JavaScript.
- **Android** gives a run to `RunWorker`. WorkManager stops it after 10 minutes,
  which cancels the coroutine and reports `expiring`.
- **Verify** on Android once the task is due, with
  `adb shell cmd jobscheduler run -f <package> <job id>`. WorkManager refuses a
  job before its time, and starts the wait anew after `am kill` or
  `am force-stop`. Verify on an iOS device with
  `_simulateLaunchForTaskWithIdentifier:`. A simulator accepts no request.
