# 0028: A view is declared in the spec and driven through its module

## Status

Accepted. Approved by Hyo on 2026-12-21, who asked for every native module Petgu uses, which
includes an image, a video player, and a date picker: modules that draw.

## Context

A spec declares functions and events. It cannot declare something React
renders, so a module cannot offer `<ImageView source={...} />`.

React Native draws a native view through a Fabric component: a C++ props
struct, an event emitter, a shadow node, an Objective-C++ view class, and a
Kotlin view manager, generated from a second kind of spec written in
TypeScript. Generating that from Rust would add a second path for every
type: C++ struct to Objective-C to Swift, and `ReadableMap` to Kotlin, next
to the wire format members already use
([0002](0002-ffi-wire-format.md)).

Members already carry typed values to Swift and Kotlin, on every platform,
with tests.

## Decision

1. **A spec may declare views next to its module.**

   ```rust
   #[crosstive::view(name = "ImageView", props = ImageProps)]
   pub trait ImageView {
       /// Starts loading again.
       fn reload(&self);

       /// The picture is on screen.
       #[crosstive::event]
       fn load(&self) -> ImageLoad;
   }
   ```

   `props` names a record. A method is a command the app calls on one view.
   An event is declared as on a module. A module trait may be empty when the
   package offers only views.

2. **TypeScript gets a React component.** `ImageView` takes the record's
   fields as props, each event as `onLoad`, the props of React Native's
   `View`, and a `ref` with the commands. An `Option` field may be left out.

3. **The author writes a view class and nothing about React Native.**
   - Swift: a `UIView` subclass that adopts the generated `ImageViewSpec`:
     `init()`, `func update(_ props: ImageProps)`, one method per command,
     and `var events: ImageViewEvents` to emit with.
   - Kotlin: an `android.view.View` subclass with the same shape, constructed
     from a `Context`.
   - Web: a React component in `web/`, typed by the generated props. It
     gets the fields, the handlers, and the `ref`, and fills its parent; the
     generated component puts it in a `View` that takes the `style`.

4. **One Fabric component per module hosts its views.** The generator
   writes the same small container, `Crosstive<Module>View`, into each
   module that declares views. It is an empty view with two props, the
   view's type and an id the component chose. The generated component
   renders it and sends props, commands, and events through hidden members of
   the module, addressed by that id. They cross in the wire format like any
   member.

   The container is in the module, not in `crosstive`, because a module
   already builds C++ and Objective-C++ against React Native's headers in
   CocoaPods, in its `Package.swift`, and in its Android CMake target, and
   React Native finds a component through the package that ships it. What
   the containers share, the registry of views by id, is in the
   `crosstive` Swift and Kotlin runtimes.

   The container creates the author's view when both it and the first props
   exist, in either order, and sizes it to fill the container.

5. **A view takes its size from its style.** The container does not measure
   the author's view. A view with a natural size documents it.

## Consequences

- A view costs no new type conversion: every type a member can carry, a prop
  can carry.
- Props reach the view a moment after React's commit, not inside it. A prop
  cannot be driven by a native animation. `style` still can, because the
  container is an ordinary view.
- Many instances share one event subscription per event, which the generated
  component splits by id.
- The IR gains `views`. A language backend that does not know views still
  generates a working module, because the hidden members are ordinary
  members.

## Alternatives

- **Generate a Fabric component per view** from the Rust spec. Props would
  arrive inside the commit and could be animated natively. It needs the
  second conversion path above for every type, in three languages, and
  limits props to the types React Native's component generator accepts.
- **Hand-write each view's Fabric component.** No generator work, and every
  view module would carry React Native code the rest of the module set does
  not.
- **One JSON prop.** A generic container with a single untyped prop needs no
  hidden members, and loses the wire format's types: bytes, 64-bit integers,
  and errors on a missing field.
