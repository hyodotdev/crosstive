# SystemUi Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to SystemUi.

- **The color is not kept** across restarts: the launch screen covers the app
  until JavaScript sets it again.
- **Keeping the launch screen builds on the template.** On Android the system
  keeps its start screen until the first frame, so a second pre-draw listener
  holds that frame back. On iOS the template's loading view leaves at the first
  render, so the storyboard's view is laid over the window.
- **The bar's style uses the platform's own controller from Android 11.** Once
  React Native has set the status bar through it, the system no longer reads the
  flag that `WindowInsetsControllerCompat` sets.
- **The activity is looked up on the main thread.** JavaScript can run before
  the first activity has resumed, and `hideLaunchScreen` must also work while
  the app is in the background, where there is no current activity.
