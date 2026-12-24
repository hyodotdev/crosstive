# Widgets Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Widgets.

- **The build writes the list of widgets**, from `widgets` in `crosstive.json`:
  `AppWidgets.swift` in the extension, and `AppWidgets.kt` with its receivers and
  resources on Android. Both name a class `<name>HomeWidget`, by which
  `HomeWidget.all` finds the widgets. `crates/crosstive-cli/src/widgets.rs` calls
  `appWidget` and extends `HomeWidget`, so change them together.
- **The system draws while the app is closed**, so everything a face needs is saved
  first: in the app group on iOS, in the app's files on Android. A saved widget
  outlives an update of the app: only add optional fields to it.
- **`check` and the choice of a face have the same rules in Swift and Kotlin**;
  change both together.
- **Launchers take only a few kinds of views**, and some methods of them only from
  Android 12. A method that is not marked for remote views fails in the launcher,
  not in the app: "Can't load widget" shows in place of the widget.
- **A launcher applies a new face to the views it has**, so a face must also undo what
  the last one set: rows are removed first, and a missing picture is set to none.
- **Without a width, a running time takes the whole row** on iOS.
- **Verify:** add each size, turn on dark mode, close the app, restart the device, and
  look at a face with `fromMs` when its time comes.
