---
title: AppIcon
description: Changes the app's icon to another one that came with the app. Implemented in Swift and Kotlin.
generated: api app-icon
---

```bash
npx crosstive add app-icon
```

```ts
import { AppIcon } from "@crosstive/app-icon";

await AppIcon.set("dark");
await AppIcon.set(null); // the usual icon
```

## Setup

Name the other icons in `crosstive.json`, and build the app again:

```json
{
  "icon": "assets/icon.png",
  "alternateIcons": {
    "dark": { "icon": "assets/icon-dark.png" },
    "gold": {
      "icon": "assets/icon-gold.png",
      "adaptiveIcon": {
        "foregroundImage": "assets/icon-gold-adaptive.png",
        "backgroundColor": "#F5C542"
      }
    }
  }
}
```

Each `icon` is a square PNG, at least 1024 pixels wide, as the app's own. Android
8 and later draw `adaptiveIcon` in the launcher's shape; set it for each icon
when the app's own has one, with [the same keys](/cli/build#icons). An icon the
app changes to is always a PNG on iOS, also when the app's own is an Icon
Composer file. A name has only lowercase letters and digits.

## Let the user choose

```tsx
import { AppIcon, AppIconError } from "@crosstive/app-icon";
import { useEffect, useState } from "react";
import { Button, Text, View } from "react-native";

export function IconPicker() {
  const [icon, setIcon] = useState<string | null>(null);

  useEffect(() => {
    AppIcon.current().then(setIcon);
  }, []);

  const choose = async (name: string | null) => {
    try {
      await AppIcon.set(name);
      setIcon(name);
    } catch (error) {
      if (!(error instanceof AppIconError)) throw error;
      console.warn(error.message);
    }
  };

  return (
    <View>
      <Text>{icon ?? "usual"}</Text>
      {[null, ...(AppIcon.names() ?? [])].map((name) => (
        <Button
          key={name}
          title={name ?? "Usual"}
          onPress={() => choose(name)}
        />
      ))}
    </View>
  );
}
```

- **iOS** changes the icon at once and tells the user in an alert. Apple allows a
  change only when the user asked for it.
- **Android** changes the icon when the user leaves the app, not while the app shows
  a screen of another one, such as the camera. Some launchers take a few seconds. An icon the user put on the home screen can disappear with
  the change; it stays in the list of all apps. The change also removes the
  [quick actions](/modules/quick-actions) of the old icon, so set them each time
  the app starts. When an update of the app no longer has the icon that the user
  chose, the usual one comes back.

## Errors

| Code          | When                                   | Then                         |
| ------------- | -------------------------------------- | ---------------------------- |
| `not-found`   | `alternateIcons` has no such name      | Offer one of `names()`       |
| `not-visible` | The app is not on screen               | Change it when the user asks |
| `failed`      | Anything else; `message` holds details | Show it                      |
