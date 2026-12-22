---
title: SystemUi
description: The launch screen, the color behind the app, and Android's navigation bar, implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api system-ui
---

```bash
npx crosstive add system-ui
```

```ts
import { SystemUi } from "@crosstive/system-ui";

SystemUi.setBackgroundColor("#212121");
SystemUi.keepLaunchScreen(); // until SystemUi.hideLaunchScreen()
```

## Setup

Nothing.

## Keep the launch screen until the app is ready

The launch screen leaves by itself at the first render. An app that first has
to read a session or load a font keeps it longer, so nobody sees a half-empty
screen. Call `keepLaunchScreen` outside of any component, and
`hideLaunchScreen` once there is something to show:

```tsx
import { SystemUi } from "@crosstive/system-ui";
import { useEffect, useState } from "react";
import { Text } from "react-native";

SystemUi.keepLaunchScreen();

const loadName = async () => "Ada"; // your session, fonts, or settings

export default function App() {
  const [name, setName] = useState<string>();
  useEffect(() => {
    loadName()
      .then(setName, () => setName("guest")) // hide it after a failure too
      .finally(() => SystemUi.hideLaunchScreen());
  }, []);
  return name ? <Text>Hello, {name}</Text> : null;
}
```

**Nothing hides it for you.** An app that never calls `hideLaunchScreen` stays
on its launch screen, so call it after a failure too. A page on the web has no
launch screen, and both members do nothing there.

## Android's navigation bar

```ts
import { SystemUi } from "@crosstive/system-ui";
import { Platform } from "react-native";

if (Platform.OS === "android") {
  SystemUi.setNavigationBarStyleAndroid("dark"); // light buttons on a dark app
  SystemUi.setNavigationBarHiddenAndroid(true); // a game or a full-screen photo
}
```

The app draws behind the bar, so the bar takes the color of your screen, and
the style only says how its buttons or handle are drawn. While it is hidden, a
swipe from the edge shows it for a moment. The status bar at the top is React
Native's own `StatusBar`.

## The color behind the app

The color is behind the app's first view. It shows while the keyboard moves,
the device rotates, or one screen slides over another. Set it again when the
app changes its theme. In a browser it is the color behind the page, which shows
where the user scrolls past its end. It takes `#RRGGBB`; anything else fails with
`invalid-color`.
