---
title: Colors, dark mode, and fonts
description: Change the colors of every component at once, add colors of your own with types, let people choose light or dark, and use your font.
generated: colors, props ThemeConfig
---

The components read their colors and their font from one theme. `UIProvider`
makes it, and follows the system's light and dark mode.

## Change a color

Give the colors that differ. The rest keep their defaults, which are
[listed below](#colors).

```tsx
<UIProvider
  themeConfig={{
    customTheme: {
      light: {
        role: { primary: "#1D4ED8" },
        button: { primary: { bg: "#1D4ED8", text: "#FFFFFF" } },
      },
      dark: {
        role: { primary: "#93C5FD" },
        button: { primary: { bg: "#93C5FD", text: "#000000" } },
      },
    },
  }}
>
```

`role.primary` colors lines, icons, and text on the page. `button.primary` is the
fill of a button and the text on it. Set both to keep them alike.

The default colors are easy to read on each other. Check the contrast of your
own: small text needs 4.5 to 1.

## Add a color of your own

Describe it once, and TypeScript completes it everywhere:

```ts
// theme.ts
import type { CustomTheme } from "@crosstive/ui";

declare module "@crosstive/ui" {
  interface AppTheme {
    bg: { card: string };
  }
}

export const customTheme: CustomTheme = {
  light: { bg: { card: "#F5F5F4" } },
  dark: { bg: { card: "#1C1917" } },
};
```

A color that you add has no default, so both sides have to give it.

## Read the theme

```tsx
import { useTheme } from "@crosstive/ui";
import { View } from "react-native";

function Panel() {
  const theme = useTheme();
  return <View style={{ backgroundColor: theme.bg.paper }} />;
}
```

In a [`styled` template](/ui/styling) it is `theme`. Beside the colors it tells
the [size of the window](/ui/responsive).

## Let people choose light or dark

`changeThemeType` takes `light`, `dark`, or `system`, which follows the device
again. The choice lasts until the app closes. To keep it, store it and start
with it:

```tsx
// appearance.ts
import { Kv } from "@crosstive/kv";
import type { ThemeChoice } from "@crosstive/ui";

export const choices: ThemeChoice[] = ["system", "light", "dark"];

export const savedChoice = (): ThemeChoice =>
  choices.find((choice) => choice === Kv.get("theme")) ?? "system";
```

```tsx
// App.tsx
<UIProvider themeConfig={{ initialThemeType: savedChoice() }}>
```

```tsx
// app/settings.tsx
import { Kv } from "@crosstive/kv";
import { RadioGroup, useUI } from "@crosstive/ui";
import { useState } from "react";
import { choices, savedChoice } from "../appearance";

export default function Settings() {
  const { changeThemeType } = useUI();
  const [choice, setChoice] = useState(savedChoice);
  return (
    <RadioGroup
      data={choices}
      labels={["System", "Light", "Dark"]}
      selectedValue={choice}
      selectValue={(next) => {
        setChoice(next);
        changeThemeType(next);
        Kv.set("theme", next);
      }}
      title="Appearance"
    />
  );
}
```

A [page that a server draws](/guides/web#write-pages-a-server-can-draw) cannot
read what the browser stored. Start such an app with `system`, and read the
choice in an effect; do the same with `choice` in the settings:

```tsx
// App.tsx
const [initialThemeType, setInitial] = useState<ThemeChoice>("system");
useEffect(() => setInitial(savedChoice()), []);

<UIProvider themeConfig={{ initialThemeType }}>
```

Without an argument `changeThemeType` changes to the other theme, for a switch
with two sides.

On iOS and Android the alerts and pickers of the system take the chosen theme
too, and so does the clock at the top of the screen with the
[setup](/ui#install-it). The keyboard does on iOS; on Android it has a theme of
its own. A `UIProvider` inside another one changes only the part below it, and on Android
and the web the messages opened there stay inside that part.

## Use your own font

List the files, and build the app again:

```json
{
  "fonts": ["assets/fonts/Inter-Regular.otf", "assets/fonts/Inter-Bold.otf"]
}
```

Then name them. A name is the file name without its extension:

```tsx
<UIProvider
  font={{ body: { normal: "Inter-Regular", bold: "Inter-Bold" } }}
>
```

[`Typography`](/ui/typography) and the components use the font. React Native's
own `Text`, a `Link`, and the titles that the router draws keep the font of the
system. Give a title yours with
`screenOptions={{ headerTitleStyle: { fontFamily: "Inter-Bold" } }}` on `Stack`.
