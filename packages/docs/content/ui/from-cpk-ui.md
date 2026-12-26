---
title: Move from CPK UI or kstyled
description: Replace cpk-ui, kstyled, and @expo/react-native-action-sheet with one package that needs nothing from Expo, step by step.
---

`@crosstive/ui` grew out of cpk-ui and kstyled. The components look the same
and most props kept their names, so most of the work is changing imports.

## 1. Change the packages

The package has no Pretendard. If your app uses it, first copy the files you
need from `node_modules/cpk-ui/fonts/pretendard` into your project.

[Set up `@crosstive/ui`](/ui#install-it), then remove what it replaces:

```bash
npm uninstall cpk-ui kstyled babel-plugin-kstyled @expo/react-native-action-sheet @expo/vector-icons expo-font expo-haptics
```

Leave out the ones that your own code still imports. In `babel.config.js`, remove
the entry of `babel-plugin-kstyled`; `@crosstive/ui/babel` has no options.

## 2. Change the imports

| Before                                      | Now                              |
| ------------------------------------------- | -------------------------------- |
| `cpk-ui`, and paths such as `cpk-ui/Button` | `@crosstive/ui`                  |
| `Accordion`                                 | `@crosstive/ui/accordion`        |
| `Calendar`                                  | `@crosstive/ui/calendar`         |
| `DonutChart`                                | `@crosstive/ui/donut-chart`      |
| `LineChart`                                 | `@crosstive/ui/line-chart`       |
| `PageIndicator`                             | `@crosstive/ui/page-indicator`   |
| `ParallaxHeader`, `useParallaxHeader`       | `@crosstive/ui/parallax-header`  |
| `PinchZoom`                                 | `@crosstive/ui/pinch-zoom`       |
| `ReorderableList`                           | `@crosstive/ui/reorderable-list` |
| `kstyled`                                   | `@crosstive/ui/styled`           |

A type comes from the same path as its component. The eight components with a path
of their own [use further libraries](/ui#animations-and-gestures).

## 3. Change the names

| Before                                           | Now                                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------------------- |
| `CpkProvider`                                    | [`UIProvider`](/ui/theming)                                                       |
| `useCPK()`                                       | `useUI()`                                                                         |
| `media` of `useCPK()`                            | The same flags on the theme, such as `theme.isTablet`                             |
| `CpkThemeParams`                                 | `ThemeColors`                                                                     |
| `ThemeParam`                                     | `CustomTheme`                                                                     |
| `CpkTheme`, `DoobooTheme`                        | `Theme`                                                                           |
| `interface DefaultTheme` of `kstyled`            | [`interface AppTheme` of `@crosstive/ui`](/ui/theming#add-a-color-of-your-own)    |
| `defineTheme(theme)`                             | The object itself                                                                 |
| `iconType` of `Rating`                           | `icon`, with the name of the icon: `Star`, `Heart`, `Circle`, `Drop`, or `Square` |
| `collapseOnStart={false}` of `Accordion`         | `expandAllOnStart`                                                                |
| `ImpactFeedbackStyle.Light` for `hapticFeedback` | `"light"`, and so on for the other strengths                                      |
| `StatusBarBrightness`                            | [`StatusBar` in the setup](/ui#install-it)                                        |

The type check lists what is left:

```bash
npx tsc --noEmit
```

## 4. Move the font

A font is part of the app now, so there is nothing to load and no
`assetLoaded`, `onFontError`, or `fontLoadTimeout` to wait for. Put the files in
your project and [name them](/ui/theming#use-your-own-font).

`setFontFamily`, which changed the font of every `Text`, is gone: React Native
no longer allows it. Use [`Typography`](/ui/typography), or give your own `Text`
a `fontFamily`.

## 5. Look at the colors

The default colors are those of cpk-ui 1.x. Before 1.0, several were lighter and
harder to read. To keep them, [give them back](/ui/theming#change-a-color):

```ts
import type { CustomTheme } from "@crosstive/ui";

export const customTheme: CustomTheme = {
  light: {
    role: {
      secondary: "#3D8BFF",
      success: "#1CD66C",
      warning: "#E2B101",
      danger: "#F84444",
      info: "#307EF1",
      link: "#A351F4",
    },
    text: { placeholder: "#787878" },
    button: {
      secondary: { bg: "#3D8BFF", text: "#FFFFFF" },
      success: { bg: "#1CD66C", text: "#FFFFFF" },
      danger: { bg: "#F84444", text: "#FFFFFF" },
      warning: { bg: "#E2B101", text: "#FFFFFF" },
      info: { bg: "#307EF1", text: "#FFFFFF" },
    },
  },
  dark: {
    role: { danger: "#FF3C3C", link: "#A351F4" },
    text: { validation: "#FF2C2C" },
    button: { danger: { bg: "#FF3C3C", text: "#000000" } },
  },
};
```

## 6. Replace the action sheet

`ActionSheetProvider` and `useActionSheet` become `useUI`. Each item has its own
`onPress`, so there are no indexes to compare:

```tsx
import { Button, useUI } from "@crosstive/ui";

function PhotoOptions({
  onShare,
  onDelete,
}: {
  onShare: () => void;
  onDelete: () => void;
}) {
  const { actionSheet } = useUI();
  return (
    <Button
      text="Options"
      onPress={() =>
        actionSheet.open({
          title: "Photo",
          items: [
            { text: "Share", onPress: onShare },
            { text: "Delete", destructive: true, onPress: onDelete },
          ],
        })
      }
    />
  );
}
```

The sheet has a cancel button by itself. `cancelText` changes its words, and
`onCancel` runs when it is closed without a choice. See
[`ActionSheet`](/ui/action-sheet).

## What works differently

The look is that of cpk-ui 1.1.1. These parts differ:

- `Slider` moves when the finger lifts, or once it has moved sideways by 5 points.
  A page that you scroll with a finger on the slider no longer changes its value.
- `Tooltip` no longer presses its child after a long press that shows the text.
- `Calendar` finishes a page turn that another touch interrupts, so the month on
  screen is the one it reports.
- On iOS, `alertDialog` and `snackbar` appear above a native modal, and an opening
  dialog closes the keyboard.
- `RadioButton` wraps a long label, and its disabled label follows the theme.
- `OptionList` with `scrollEnabled={false}` keeps its full height in a column that is
  too short for it.
- `Accordion` shows a section that is open from the start at once, without a fade.

## What has no counterpart

These helpers were not about components, and are gone:

- `useOptimizedStyles` and `useStyleArray`. Use `useMemo` where a style is
  expensive to make.
- `useFadeAnimation`, `useSlideAnimation`, and `useRotateAnimation`. Use
  Reanimated, or React Native's `Animated`.
- The platform and accessibility helpers, such as checks for the platform. Use
  React Native's `Platform` and `AccessibilityInfo`. `useReduceMotion` is still
  there.
