# 0033: An app lists its intents, and JavaScript answers them

## Status

Accepted on 2026-12-24. Hyo read a summary and left the decision to the agent that
wrote it.

## Context

Siri, Shortcuts, Spotlight, and the Action button run an app's intents. Xcode reads
them from the Swift of the app itself while it builds: each is a type, and its title,
phrases, and parameters must be constants. So a module cannot bring them, and
JavaScript cannot add one while the app runs.

iOS runs an intent also while the app is closed. It starts the app without a screen
and allows it 30 seconds.

## Decision

1. **`appIntents` in `crosstive.json` lists what people can ask for**: `name`,
   `title`, `description`, `phrases`, `symbol`, `opensApp`, `summary`, and
   `parameters`.

   ```json
   {
     "appIntents": [
       {
         "name": "OrderDrink",
         "title": "Order a drink",
         "phrases": ["Order a drink with {app}"]
       }
     ]
   }
   ```

2. **The build writes `AppIntents.swift` into the app target.** Without an entry, or
   without `@crosstive/app-intents`, it adds nothing.

3. **JavaScript answers an intent through the module**, with a text that Siri says.
   The generated code and the module meet in `AppIntentBridge` of the runtime, so the
   app target does not import a module.

4. **JavaScript starts without a screen** for an intent that finds the app closed, as
   [0029](0029-a-module-can-start-javascript.md) allows.

5. **What people choose from is data.** `setChoices` fills a list that a parameter
   names, and the module keeps it for when the app is closed.

## Consequences

- An answer can change with an update of the JavaScript alone. A new intent, a title,
  or a phrase needs a build.
- An intent answers with text. It cannot show a view of its own.
- People's shortcuts save the names. A renamed intent is a new one, and shortcuts with
  the old one stop working.
- Apple's ready-made kinds of intents, such as the ones for mail or photos, are not
  covered.

## Alternatives

- **Swift files in the app**, as other frameworks ask for. Each app would write Swift
  and a bridge to JavaScript, which it chose React Native to avoid.
- **One general intent with the name as a parameter.** It needs no build step, but
  Siri knows no phrases for it, and people see one entry for everything.
