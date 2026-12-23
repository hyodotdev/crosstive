---
title: AppIntents
description: What your app does, in Siri, Shortcuts, Spotlight, and on the Action button. List the intents in crosstive.json and answer them in JavaScript, also while the app is closed. Implemented in Swift with App Intents.
generated: api app-intents
---

```bash
npx crosstive add app-intents
```

List what people can ask for in `crosstive.json`, and build the app again:

```json
{
  "appIntents": [
    {
      "name": "OrderDrink",
      "title": "Order a drink",
      "description": "Orders a drink to your table.",
      "symbol": "cup.and.saucer",
      "phrases": ["Order a drink with {app}", "Order {drink} with {app}"],
      "parameters": [
        {
          "name": "drink",
          "title": "Drink",
          "type": "choice",
          "list": "drinks",
          "question": "Which drink?"
        }
      ]
    }
  ]
}
```

Then fill the list of drinks and answer the intent, outside of your components, such as in `index.js`:

```ts
import { AppIntents } from "@crosstive/app-intents";

declare function placeOrder(drink: unknown): Promise<number>;

if (AppIntents.isAvailable()) {
  AppIntents.setChoices("drinks", [
    { id: "tea", title: "Tea" },
    { id: "lemonade", title: "Lemonade" },
  ]).catch(console.warn);
}

AppIntents.onAsked(async ({ id, intent, values }) => {
  if (intent !== "OrderDrink") return;
  try {
    const table = await placeOrder(values.drink);
    await AppIntents.answer(id, `It is on its way to table ${table}.`);
  } catch {
    await AppIntents.refuse(id, "The bar does not answer. Try again later.");
  }
});
```

Once the app has run and filled the list, people can say "Order a drink with My App" to Siri, without
setting anything up. The intent is also in Spotlight, in the Shortcuts app, and on the Action button of an
iPhone.

## The app may be closed

iOS starts the app without a screen when it is closed, and your JavaScript with it. So listen when the
file loads: a listener in a component is not there yet, because no component is on screen.

The user waits for the answer. iOS allows 30 seconds, so after 25 the module says that it takes too long.
An intent that no listener took by then is dropped, and does not run when the app opens later.

An intent whose `opensApp` is `true` brings the app to the front instead, and expects no answer. Use one
for what needs a screen:

```json
{
  "appIntents": [
    {
      "name": "OpenOrders",
      "title": "Open my orders",
      "phrases": ["Show my orders in {app}"],
      "opensApp": true
    }
  ]
}
```

The first listener takes every intent that waited while the app started, and one added later gets none of
them. So take this one in the listener of `index.js` too, and keep it until your first screen is there:

```ts
import { AppIntents } from "@crosstive/app-intents";
import { useEffect } from "react";

let isWanted = false;
let show = () => {
  isWanted = true;
};

AppIntents.onAsked(({ intent }) => {
  if (intent === "OpenOrders") show();
  // Answer your other intents here.
});

/** Call it in your root component, with what shows the orders. */
export function useOrdersIntent(showOrders: () => void) {
  useEffect(() => {
    const keep = show;
    show = showOrders;
    if (isWanted) showOrders();
    isWanted = false;
    return () => {
      show = keep;
    };
  }, [showOrders]);
}
```

## Setup

Each entry of `appIntents` is an intent:

| Key           | What it is                                                                           |
| ------------- | ------------------------------------------------------------------------------------ |
| `name`        | What the app calls it. Keep it: people's own shortcuts name it                       |
| `title`       | What people see in Shortcuts and Spotlight                                           |
| `description` | A sentence below the title                                                           |
| `phrases`     | What people say to Siri. Each has `{app}` for the app's name. The first one is shown |
| `symbol`      | The SF Symbol beside it. `app` unless set                                            |
| `opensApp`    | Whether it opens the app. `false` unless set                                         |
| `summary`     | The line that Shortcuts shows, with parameters in it: `Order {cups} of {drink}`      |
| `parameters`  | What it asks for                                                                     |

An intent without `phrases` is only in the Shortcuts app. iOS takes phrases of ten intents.

Each entry of `parameters` is something the intent needs:

| Key        | What it is                                                |
| ---------- | --------------------------------------------------------- |
| `name`     | Its name in `values`                                      |
| `title`    | What people see                                           |
| `type`     | `text`, `number`, `boolean`, `date`, or `choice`          |
| `list`     | For a `choice`, the name of the list to choose from       |
| `question` | What Siri asks when it is missing                         |
| `optional` | Whether the intent goes on without it. `false` unless set |

A phrase can hold one parameter, which must be a `choice` that is not `optional`: Siri has to know
beforehand what people may say. For everything else it asks.

## Let people choose

`setChoices` fills a list. It stays until the next call, so call it whenever the list changes:

```ts
import { AppIntents } from "@crosstive/app-intents";

if (AppIntents.isAvailable()) {
  await AppIntents.setChoices("drinks", [
    { id: "tea", title: "Tea", symbol: "cup.and.saucer" },
    { id: "lemonade", title: "Lemonade", synonyms: ["lemon soda"] },
  ]);
}
```

`values.drink` is then the `id` of one of them. Siri learns the titles and the synonyms, so "Order
lemon soda with My App" works.

## Suggest it at the right time

Tell the system when the user does the same thing in the app. It learns from that, and suggests the
intent on the Lock Screen and in Spotlight:

```ts
import { AppIntents } from "@crosstive/app-intents";

if (AppIntents.isAvailable()) {
  await AppIntents.donate("OrderDrink", { drink: "tea" });

  // When the user signs out:
  await AppIntents.forgetDonations();
}
```

## Things to know

- App Intents need iOS 16. On an older system `isAvailable()` is `false`, and nothing shows. On Android and
  the web it is not `true` either, and the async calls reject with `unavailable`.
- A new intent, a phrase, or a title needs a build. Lists and answers change at any time.
- Siri takes the phrases in the language they are written in.
- Android has no such thing for all apps yet. Its assistant opens your app with a link, and
  `@crosstive/quick-actions` puts actions on the app's icon on both systems.
- Try it on an iPhone: run the intent in the Shortcuts app, then say one of its phrases to Siri. The
  Shortcuts app of the simulator lists your intents, but iOS runs them only for an app that a team
  signed, which a build for the simulator is not. `donate` ends with the error `failed` there.
