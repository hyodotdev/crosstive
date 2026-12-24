# VisualEffects Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to VisualEffects.

- **No children.** A Crosstive view hosts none, so an effect lies under the
  content as its sibling and must not take that content into the blur.
- **iOS blur strength** is a paused `UIViewPropertyAnimator` that sets the
  effect, since `UIBlurEffect` has no radius. The system finishes a paused
  animation in the background, so the view builds it again on return, and
  stops it before it goes away, as UIKit requires.
- **iOS glass corners.** `GlassView` reads the `cornerRadius` React Native
  set on the component and gives it to `cornerConfiguration`; a glass that is
  only clipped shows a straight edge at round corners.
- **Android blur** (API 31) records what the window draws before the view into
  a `RenderNode` with a blur effect. `ViewGroup.drawChild` draws another
  parent's child, as AndroidX's `GhostViewPort` does, and refers to its display
  list, so nothing is rendered twice on the CPU. The node is recorded again in
  `onPreDraw`: a change in a referred view alone does not redraw the blurred
  layer, and recording asks for no further frame, so an idle screen stays idle.
- **Mesh gradient.** SwiftUI draws it from iOS 18. Everywhere else the module
  draws the same Catmull-Rom surface: Android as triangles with
  `drawVertices`, which its hardware canvas takes from Android 10, and older iOS
  and the web as a small picture that the system scales up.
- **Verify** the gradient with the Sky sample, and the others with the Frosted sample: the bar blurs the
  photos while they scroll, and its own text stays sharp.
