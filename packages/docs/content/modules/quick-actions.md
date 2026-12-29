---
title: QuickActions
description: The actions that a long press on the app's icon shows, and which one the user chose. Implemented in Swift and Kotlin.
generated: api quick-actions
---

```bash
npx crosstive add quick-actions
```

```ts
import { QuickActions } from "@crosstive/quick-actions";
import { Image } from "react-native";

export async function setQuickActions(): Promise<void> {
  await QuickActions.set([
    {
      id: "new-note",
      title: "New note",
      symbolIOS: "square.and.pencil",
      imageUriAndroid: Image.resolveAssetSource(require("./new-note.png"))?.uri,
    },
    { id: "search", title: "Search", symbolIOS: "magnifyingglass" },
  ]);
}
```

The actions stay until the next `set`, also while the app is closed. Set them
again when they should change, for example after the user signs in, and pass an
empty list to remove them. The build needs nothing from you. An app whose native
projects you maintain by hand copies `SceneDelegate.swift` from a new app.

## Open the right screen

`onChosen` reports the action, including the one that started the app. With the
[router](/guides/navigation), listen in the root layout:

```tsx
import { QuickActions } from "@crosstive/quick-actions";
import { Stack, useRouter } from "@crosstive/router";
import { useEffect } from "react";

export default function RootLayout() {
  const router = useRouter();

  useEffect(() => {
    const chosen = QuickActions.onChosen(({ id }) => {
      if (id === "new-note") router.push("/notes/new");
      if (id === "search") router.push("/search");
    });
    return () => chosen.remove();
  }, [router]);

  return <Stack />;
}
```

`data` carries values of your own, such as which conversation to open:

```ts
import { QuickActions } from "@crosstive/quick-actions";

type Chat = { id: string; name: string };

export const showRecentChats = (chats: Chat[]) =>
  QuickActions.set(
    chats.slice(0, 3).map((chat) => ({
      id: `chat-${chat.id}`,
      title: chat.name,
      subtitle: "Write a message",
      symbolIOS: "bubble.left",
      data: { chat: chat.id },
    })),
  );
```

`onChosen` gives the same `data` back.

## Limits

- Home screens show about four actions, the first ones first. iOS lists its
  own, such as removing the app, below yours.
- **iOS** draws `symbolIOS`, the name of an
  [SF Symbol](https://developer.apple.com/sf-symbols/).
- **Android** shows actions from 7.1 on. On 7.0 `set` changes nothing.
- **Android** draws `imageUriAndroid`, any picture of your app or a `file://` URI. A
  square of 192 × 192 pixels fits every screen. Users can also drag an action
  onto the home screen, where it stays until they remove it.

## Errors

| Code            | When                                                  | Then                                |
| --------------- | ----------------------------------------------------- | ----------------------------------- |
| `too-many`      | Android takes no more than `limit` actions, mostly 15 | Set fewer                           |
| `unreadable`    | `imageUriAndroid` is not a picture the app can read   | Check the URI                       |
| `invalid-input` | An `id` or a `title` is empty                         | Give each action both               |
| `failed`        | Android refuses frequent changes in the background    | Set them while the app is on screen |
