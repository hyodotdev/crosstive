# OnDeviceAi Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to OnDeviceAi.

- **The instructions of `summarize`, `rewrite`, and `proofread` are the same
  words** in Swift, Kotlin, and TypeScript. Change all three together. The user's text
  is always the prompt and never part of the instructions.
- **Input is checked before the model is asked**, with the same messages on
  every platform, so `invalid-input` needs no model. The schema subset is
  what Apple's `DynamicGenerationSchema` can express; every platform refuses
  the rest, also where it knows more.
- **One answer at a time** on every platform. `running` (`Answers` in Swift)
  holds it, and `cancel` and a reload stop it. `cancels` counts, for a `cancel` that
  comes before the answer began.
- **iOS:** Foundation Models from iOS 26, weakly linked through availability
  checks. iOS 27 renamed the errors, so `Failure` reads both families. The helpers use
  the guardrails Apple offers for changing a text the user already has; `generate`
  uses the default ones. The members iOS 27 adds are behind
  `#if compiler(>=6.4)`, so Xcode 26 still builds the module.
- **Android:** only the released Prompt API of ML Kit (`genai-prompt`), not the
  task APIs, which are in beta. It needs Android 8 while an app may start at
  7, so the manifest overrides its minimum and `client` is null below. It
  takes a schema only as a class known when the app is built, so the schema goes
  into the prompt and `AnswerShape.fit` checks the answer.
- **The web:** the Prompt API of Chrome. `promptStreaming` gives parts, which the
  module joins. Chrome ignores `temperature` on pages.
- **Verify:** cases without needs run anywhere. `on-device-model` needs a
  model that is ready: the iOS simulator uses the one of its Mac, with Apple
  Intelligence turned on. An Android emulator has none.
