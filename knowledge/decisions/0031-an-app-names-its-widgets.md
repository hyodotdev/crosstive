# 0031: An app names its widgets, and the build adds them

## Status

Accepted on 2026-12-24. Hyo read a summary and left the decision to the agent that
wrote it.

## Context

A widget needs something from the app before it runs. iOS wants a type for each
widget in the extension that [0030](0030-a-module-can-bring-an-app-extension.md)
adds, with its title and sizes. Android wants a receiver class for each in the
app's manifest, with an XML resource. A module cannot ship them, because only the
app knows how many widgets it has and what they are called.

Both systems draw a widget while the app is closed. iOS draws it in the extension,
which may use 30 MB of memory; Android in the launcher, which takes only
descriptions of a few kinds of views.

## Decision

1. **`widgets` in `crosstive.json` lists the app's widgets**: `name`, `title`,
   `description`, and `sizes`. One entry makes both platforms' widget.

   ```json
   {
     "widgets": [
       { "name": "Steps", "title": "Steps", "sizes": ["small", "lock-circle"] }
     ]
   }
   ```

2. **The build writes the code that names them**: `AppWidgets.swift` in the
   extension of `@crosstive/widgets`, and `AppWidgets.kt`, the receivers, and the
   resources in the Android project. Without an entry, or without the module,
   it adds nothing.

3. **What a widget shows is data, not code.** `Widgets.show` takes rows of texts,
   symbols, pictures, times, and progress, for each size and from a time on. The
   module draws them with SwiftUI and with remote views. The data is flat: a row
   has no rows in it.

4. **A widget runs no JavaScript.** Its taps open the app with a URL.

## Consequences

- An app cannot draw what the rows do not cover, such as a chart. It can show a
  picture of one.
- What a widget shows can change with an update of the JavaScript alone. A new
  widget, a title, or a size needs a build.
- The names are saved with the widgets on the user's screens. A renamed widget is
  a new one, and the old one shows its title only.

## Alternatives

- **React components drawn as widgets**, as `expo-widgets` does with a JavaScript
  runtime in the extension. It looks like the rest of the app's code, but such a
  component takes only a few elements, runs apart from the app's state, and costs
  memory that iOS limits. On Android it needs a second renderer.
- **SwiftUI and Glance files in the app.** Each app would write every widget
  twice, in two languages it chose React Native to avoid.
- **A fixed set of ten widgets in the module**, without anything for the build to
  write. The unused ones would show in the list where people pick a widget.
