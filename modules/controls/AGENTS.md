# Controls Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Controls.

- **Views only.** A view has no children, so `MenuArea` lies over the content that
  opens its menu.
- **`HeldValue`** keeps a control on the value the app passes: it waits for the
  answer to `changed`, and never moves a control the user holds.
- **Android draws Material 3** inside a theme of its own, so the app's theme stays
  AppCompat.
- **No switch and no date**: React Native has `Switch`, and DatePicker is a module.
- **Apple TV has none of these controls** except the segmented one, so the module
  leaves it out.
