# @crosstive/app-intents

Siri, Shortcuts, Spotlight, and the Action button for React Native. List what your app does in `crosstive.json`, and answer it in JavaScript, also while the app is closed.
Implemented in Swift with App Intents.

**Works on:** iOS.

```json
{
  "appIntents": [
    {
      "name": "CountSteps",
      "title": "Count my steps",
      "phrases": ["Count my steps with {app}"]
    }
  ]
}
```

```ts
import { AppIntents } from "@crosstive/app-intents";

AppIntents.onAsked(async ({ id, intent }) => {
  if (intent === "CountSteps") {
    await AppIntents.answer(id, "You walked 4,210 steps today.");
  }
});
```

## Install

```bash
npx crosstive add app-intents
npm install
```

Then build the app again: `npm run ios`.

Parameters, choices, and suggestions are in the
[documentation](https://crosstive.hyo.dev/modules/app-intents). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/app-intents/generated/reference.md),
which is generated from the module's Rust spec.
