# AppIcon Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to AppIcon.

- **The build makes the icons** from `alternateIcons` in `crosstive.json`: an
  icon set per name on iOS, and on Android pictures plus an `activity-alias`
  named `AppIcon_<name>` that the launcher shows. `AppIcon_` is the usual one.
- **Android changes the alias when the app leaves the screen.** Turning off the
  alias that started the app closes it, which would look like a crash. So it waits
  while any activity of the app is started, or while another app's screen covers it.
- **Android keeps the state of an alias over an update.** One that removes the chosen
  alias would leave the usual one off, and `UpdateReceiver` turns it on.
- **Whatever opens the app names its activity, never an alias:** `Crosstive.launchIntent()`.
- **iOS shows an alert** with the new icon. Only private API avoids it.
- **Verify:** on Android, change the icon, press Home, look at the launcher,
  open the app from it, tap a notification that was shown before, and change back.
