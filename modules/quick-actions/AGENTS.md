# QuickActions Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to QuickActions.

- **The action that starts the app** arrives before JavaScript runs. iOS hands
  it to the scene delegate, which passes it to `AppEvents`; Android puts it in
  the intent. `Broadcast(waits: true)` keeps it until JavaScript listens.
- **Icons** differ on purpose: iOS takes SF Symbols and pictures inside the app
  package only, and Android has no symbols.
- **Verify:** close the app, long-press its icon, choose an action, and check
  that `chosen` fires once. Then do the same while the app runs.
