---
title: Style your own views
description: Write styles as CSS beside the component, with the theme and props in them, and have them compiled into plain React Native styles.
---

`styled` makes a component from a view and a piece of CSS. While the app is
bundled, the [Babel plugin](/ui#install-it) turns that CSS into a `StyleSheet`,
so nothing is parsed while the app runs.

## Make a styled component

```tsx
import { styled } from "@crosstive/ui/styled";

const Card = styled.View`
  padding: 16px;
  border-radius: 12px;
  background-color: ${({ theme }) => theme.bg.paper};
`;
```

`styled.View`, `styled.Text`, `styled.Pressable`, and the other components of
React Native are there by name. Put any other one in parentheses, such as one
of a library or a styled component to build on:

```tsx
import { Button } from "@crosstive/ui";
import { styled } from "@crosstive/ui/styled";
import { SafeAreaView } from "react-native-safe-area-context";

const Screen = styled(SafeAreaView)`
  flex: 1;
`;

const WideButton = styled(Button)`
  align-self: stretch;
`;
```

The component has to take a `style`.

## Use props in a style

Name a prop with a `$`. It then changes the style and is not passed on to the
view:

```tsx
import { styled } from "@crosstive/ui/styled";

const Dot = styled.View<{ $active: boolean }>`
  width: 8px;
  height: 8px;
  border-radius: 4px;
  background-color: ${({ $active, theme }) =>
    $active ? theme.role.primary : theme.role.border};
`;

const dots = (
  <>
    <Dot $active />
    <Dot $active={false} />
  </>
);
```

An interpolation can also give whole declarations, or nothing:

```tsx
import { styled } from "@crosstive/ui/styled";

const Row = styled.View<{ $selected?: boolean }>`
  padding: 12px;
  ${({ $selected }) => $selected && "opacity: 0.5;"}
`;
```

## Give it default props

```tsx
import { styled } from "@crosstive/ui/styled";

const Search = styled.TextInput.attrs({
  autoCorrect: false,
  returnKeyType: "search",
})`
  padding: 12px;
`;
```

What the caller passes wins. A function gets the props and the theme.

## Write a style in place

`css` gives a style for a `style` prop. It has no props and no theme, so read
them before it:

```tsx
import { css, useTheme } from "@crosstive/ui/styled";
import { Text } from "react-native";

function Status({ online }: { online: boolean }) {
  const theme = useTheme();
  return (
    <Text
      style={css`
        font-size: 14px;
        color: ${online ? theme.role.success : theme.text.label};
      `}
    >
      {online ? "Online" : "Away"}
    </Text>
  );
}
```

## What the CSS can hold

Every style of React Native, written as CSS: `background-color` for
`backgroundColor`, `16px` for `16`, and short forms such as
`padding: 8px 16px`. There are no classes, selectors, `:hover`, or media
queries. For the size of the window, use
[`theme.isTablet`](/ui/responsive).

## In a test

A component that reads the theme needs it in a test too. Wrap it in
`UIProvider`, or in `ThemeProvider` with a `theme` of your own.
