# 0034: Crosstive has components of its own

## Status

Accepted on 2026-12-26. Hyo asked for CPK UI and kstyled inside Crosstive and
approved the plan the same day. It adds a published package and its API, and a
field that a package may state in its `package.json`.

## Context

An app needs buttons, fields, sheets, and dialogs. Its choices were libraries of
their own release, each with its own setup, and several need Expo packages: a font
loader for the icons, haptics, an action sheet. An app that leaves Expo keeps those
packages only for its components.

Hyo maintains CPK UI, a component library, and kstyled, which compiles styles. The
two are released apart, so a style that a component needs waits for a release of the
other.

## Decision

1. **`@crosstive/ui` is a JavaScript package** in `packages/ui`, released at the one
   version. It holds the components, the theme, `styled`, and its Babel plugin. It has
   no native code of its own and no module spec.
2. **It needs no Expo package.** Haptics come from `@crosstive/haptics`, the action
   sheet is a component, and the icons are a font in the package.
3. **A component that needs a further library has an entry of its own**, such as
   `@crosstive/ui/calendar`. An app that does not import it does not install the
   library.
4. **The plugin is optional.** Without it `styled` reads its templates while the app
   runs, with the same reader, and draws the same.
5. **A package can bring fonts.** `"crosstive": { "fonts": [...] }` in its
   `package.json` lists the files, and a build puts them into the app like the
   app's own `fonts`. The app's file of the same name wins.
6. **`crosstive add ui` adds `@crosstive/haptics` too**, because React Native builds
   only the native code of an app's own dependencies.
7. **`useUI()` opens what covers the screen**: `snackbar`, `alertDialog`, and
   `actionSheet`. `UIProvider` draws them once, above every screen. iOS puts a native
   modal above the app's views, so there a message and a dialog go into the window
   itself, with `react-native-screens`. An app without that package keeps the views.
8. **It looks like CPK UI 1.1.1.** A size, a space, or a color of a component changes
   only when Hyo decides so. Its stories moved with it, to a Storybook that the docs
   site serves at `/storybook/`.

## Evidence

- 43 components run on the iPad simulator, an Android emulator, and in a browser, in
  light and dark.
- 198 stories next to those of CPK UI 1.1.1 in a browser, at 390 and 1024 points, in
  light and dark, with what their buttons open: every drawn element has the same
  place, size, color, border, and shadow. A few examples have other
  words or more rows, and a section of `Accordion` that is open from the start is
  visible at once.
- Every component test runs with the plugin and again without it.
- An app from `crosstive create` with the packed package builds with no Expo package
  installed, and its icons are there without a font loader.

## Consequences

- A component, a style, and a module can change in one pull request, and an app
  updates them together.
- CPK UI and kstyled stay as they are for apps that use them. The names changed, so
  an app moves with a guide.
- `styled` needs a Babel plugin to compile. An app that does not add it gets no
  error, only slower first renders.
- Crosstive now has a look. An app that wants another one changes the theme or uses
  another library; no module or router depends on `@crosstive/ui`.

## Alternatives

- **Depend on CPK UI and kstyled.** Both need Expo packages, and a fix in a style
  would wait for two releases.
- **One package per component**, as the modules are. Components share the theme and
  the styles, and an app would list twenty packages for one form.
- **One entry for everything.** Every app would then install Reanimated, gestures, and
  SVG for a button.
