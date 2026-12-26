---
title: Responsive layout
description: One screen for a phone, a tablet, and a desktop browser, with the size of the window in the theme.
---

`UIProvider` watches the window and puts its size into the theme. It works the
same on a phone, on a tablet, in half of a split screen, and in a browser.

## Change a layout with the window

```tsx
import { useTheme } from "@crosstive/ui";
import { View } from "react-native";

function Dashboard() {
  const { isTablet } = useTheme();
  return (
    <View style={{ flexDirection: isTablet ? "row" : "column" }}>
      <Summary />
      <Activity />
    </View>
  );
}
```

A [`styled` template](/ui/styling) reads the same names without a hook:

```tsx
import { styled } from "@crosstive/ui/styled";

const Columns = styled.View`
  flex-direction: ${({ theme }) => (theme.isTablet ? "row" : "column")};
  padding: ${({ theme }) => (theme.isDesktop ? "32px" : "16px")};
`;
```

## Know when each one is on

Each turns on at a width and stays on above it. Write the phone first, then
add to it.

| Name         | On when                                      |
| ------------ | -------------------------------------------- |
| `isMobile`   | Always: the phone is the base                |
| `isTablet`   | The window is 767 points wide or more        |
| `isDesktop`  | The window is 992 points wide or more        |
| `isPortrait` | The window is at least as tall as it is wide |

A component that reads the theme draws again only when one of these changes, not for
every step of a window being resized.

A [page that a server draws](/guides/web#write-pages-a-server-can-draw) starts
in the phone's layout, and changes when the app takes it over.

## Start from the desktop instead

An app designed from the large screen down turns the rule around:

```tsx
<UIProvider themeConfig={{ responsiveDesignMode: "desktop-first" }}>
```

| Name        | On when                                |
| ----------- | -------------------------------------- |
| `isMobile`  | The window is 767 points wide or less  |
| `isTablet`  | It is wider than 767, up to 992 points |
| `isDesktop` | Always: the desktop is the base        |

## Give a component more room

A component fills the width that its parent gives it, and a `Calendar` draws
itself larger on a tablet. What it shows is yours to choose:

```tsx
import { Calendar } from "@crosstive/ui/calendar";
import { useTheme } from "@crosstive/ui";

function Month() {
  const { isTablet } = useTheme();
  return <Calendar monthsToShow={isTablet ? 2 : 1} />;
}
```
