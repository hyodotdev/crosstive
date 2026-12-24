---
title: Spotlight
description: What is in your app, in the search of the iPhone and iPad. Add notes, orders, or songs, and open the right screen when someone finds one. Implemented in Swift with Core Spotlight.
generated: api spotlight
---

```bash
npx crosstive add spotlight
```

It is for the iPhone and iPad only. Elsewhere `isAvailable()` is not `true`, and the other calls reject
with `unavailable`.

Add what people may look for, and open it when they find it:

```ts
import { Spotlight } from "@crosstive/spotlight";

type Note = { id: string; title: string; body: string };

/** Call it whenever a note is saved. */
export async function makeFindable(note: Note) {
  if (!Spotlight.isAvailable()) return;
  await Spotlight.set([
    { id: note.id, title: note.title, text: note.body, group: "notes" },
  ]);
}

/** Call it when a note is deleted. */
export async function forget(note: Note) {
  if (!Spotlight.isAvailable()) return;
  await Spotlight.remove([note.id]);
}
```

```tsx
import { Spotlight } from "@crosstive/spotlight";
import { useRouter } from "@crosstive/router";
import { useEffect } from "react";

export function OpenFoundNotes() {
  const router = useRouter();
  useEffect(() => {
    const opened = Spotlight.onOpened(({ id }) => router.push(`/notes/${id}`));
    return () => opened.remove();
  }, [router]);
  return null;
}
```

Put `OpenFoundNotes` into your root layout. The item that started the app waits for the first listener, so
nothing is lost while your screens load.

## Items

Only `id` and `title` are required:

```ts
import { Spotlight } from "@crosstive/spotlight";

if (Spotlight.isAvailable()) {
  await Spotlight.set([
    {
      id: "order-1042",
      title: "Order 1042",
      text: "2 bags of green tea, arrives on Friday",
      keywords: ["delivery", "parcel"],
      pictureUri: "https://example.com/tea.png",
      group: "orders.open",
      expiresAtMs: Date.now() + 14 * 24 * 60 * 60 * 1000,
    },
  ]);
}
```

People find an item by its title, its text, and its keywords. An item with the same `id` replaces the old
one. Without `expiresAtMs` it stays until you remove it.

A hundred items in one `set` are much faster than a hundred calls.

## Groups

A group removes many items at once. Dots put groups into groups, so `orders` also removes what is in
`orders.open`:

```ts
import { Spotlight } from "@crosstive/spotlight";

if (Spotlight.isAvailable()) {
  await Spotlight.removeGroup("orders");

  // When the user signs out:
  await Spotlight.removeAll();
}
```

Both return when iOS has the request. The items leave the search shortly after, also when the app is
closed by then.

## Search on in the app

Below the results of your app, iOS offers to search in the app. `onSearched` receives what the user
typed:

```ts
import { Spotlight } from "@crosstive/spotlight";

declare function showSearch(text: string): void;

Spotlight.onSearched(({ text }) => showSearch(text));
```

## Things to know

- Items stay on this device. They are not sent to Apple, and other people do not see them.
- iOS puts new items into its search within a few seconds, and decides itself how high they stand. The
  simulator can take two minutes.
- Do not add what must stay private, such as a password: whoever holds the unlocked phone can search.
- People can turn an app off in the Settings app under Search. Nothing tells the app about it.
- Android has no search that all apps share. `@crosstive/quick-actions` puts actions on the app's
  icon on both systems.
