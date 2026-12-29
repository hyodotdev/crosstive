---
title: Crosstive UI
description: Forty-three components, a theme with a light and a dark side, and styles compiled while the app is bundled, on iOS, Android, and the web.
---

`@crosstive/ui` draws the parts most screens need: buttons, fields, sheets,
dialogs, a calendar, and charts. Every page of this section shows the component
running, the code of that example, and its props. The
[Storybook](https://crosstive.hyo.dev/storybook/) shows every state of each, with
controls to change it.

## Install it

Three steps, once per app.

**1. Add the package.** It brings its icon font and `@crosstive/haptics`, so
build the app again:

```bash
npx crosstive add ui
npm install
npm run ios
npm run android
```

An app that `npx crosstive create` did not make also needs:

- The icon font in its native projects. `npx crosstive doctor` says
  [where it goes](/getting-started/existing-app#add-what-the-modules-require).
- `react-native-screens`, if it shows modals. Without it, iOS draws messages and
  dialogs behind them.

**2. Compile the styles.** Without the plugin the components work too, but parse
their styles while the app runs:

```js
// babel.config.js
module.exports = {
  presets: ["module:@react-native/babel-preset"],
  plugins: ["@crosstive/ui/babel"],
};
```

Restart Metro after you change this file: `npx react-native start --reset-cache`.

**3. Wrap the app.** `UIProvider` gives every screen the theme, and draws the
messages and the dialogs:

```tsx
// App.tsx
import { DarkTheme, DefaultTheme, Router } from "@crosstive/router";
import { UIProvider, useUI } from "@crosstive/ui";
import { StatusBar } from "react-native";

function Screens() {
  const { theme, themeType } = useUI();
  const dark = themeType === "dark";
  const base = dark ? DarkTheme : DefaultTheme;
  // The headers and the bars take the colors of the components.
  const colors = {
    ...base.colors,
    background: theme.bg.basic,
    card: theme.bg.basic,
    text: theme.text.basic,
    border: theme.role.border,
    primary: theme.role.primary,
  };
  return (
    <>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <Router routes={require.context("./app")} theme={{ ...base, colors }} />
    </>
  );
}

export default function App() {
  return (
    <UIProvider>
      <Screens />
    </UIProvider>
  );
}
```

## Make a first screen

```tsx
// app/index.tsx
import { Button, Typography, useUI } from "@crosstive/ui";
import { styled } from "@crosstive/ui/styled";

const Screen = styled.View`
  flex: 1;
  gap: 16px;
  padding: 20px;
  background-color: ${({ theme }) => theme.bg.basic};
`;

export default function Home() {
  const { snackbar } = useUI();
  return (
    <Screen>
      <Typography.Heading3>Hello</Typography.Heading3>
      <Button text="Save" onPress={() => snackbar.open({ text: "Saved" })} />
    </Screen>
  );
}
```

The background, the text, and the button change with the system's dark mode.

## Animations and gestures

Eight components use libraries that not every app needs, so each has an import
of its own, such as `@crosstive/ui/calendar`. Its page lists what to install.

The libraries that animate need a Babel plugin, which must be the last one:

```js
// babel.config.js
module.exports = {
  presets: ["module:@react-native/babel-preset"],
  plugins: ["@crosstive/ui/babel", "react-native-worklets/plugin"],
};
```

Restart Metro with `npx react-native start --reset-cache`.

The ones with gestures need a view around the app:

```tsx
// App.tsx
import { GestureHandlerRootView } from "react-native-gesture-handler";

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <UIProvider>
        <Screens />
      </UIProvider>
    </GestureHandlerRootView>
  );
}
```

## Components

**Actions**: [Button](/ui/button), [IconButton](/ui/icon-button), [Fab](/ui/fab), [CustomPressable](/ui/custom-pressable), [Menu](/ui/menu), [ActionSheet](/ui/action-sheet).

**Forms**: [EditText](/ui/edit-text), [Checkbox](/ui/checkbox), [RadioGroup](/ui/radio-group), [RadioButton](/ui/radio-button), [SwitchToggle](/ui/switch-toggle), [Select](/ui/select), [OptionList](/ui/option-list), [SegmentedControl](/ui/segmented-control), [Slider](/ui/slider), [Rating](/ui/rating), [TimePicker](/ui/time-picker), [Calendar](/ui/calendar), [ColorIconPicker](/ui/color-icon-picker).

**Text and content**: [Typography](/ui/typography), [Icon](/ui/icon), [Avatar](/ui/avatar), [Badge](/ui/badge), [Chip](/ui/chip), [Card](/ui/card), [Hr](/ui/hr), [Accordion](/ui/accordion), [LineChart](/ui/line-chart), [DonutChart](/ui/donut-chart).

**Messages and progress**: [AlertDialog](/ui/alert-dialog), [BottomSheet](/ui/bottom-sheet), [Snackbar](/ui/snackbar), [Tooltip](/ui/tooltip), [LoadingIndicator](/ui/loading-indicator), [ProgressBar](/ui/progress-bar), [Skeleton](/ui/skeleton), [SelectionFeedback](/ui/selection-feedback), [ErrorBoundary](/ui/error-boundary).

**Pages and lists**: [Tabs](/ui/tabs), [PageIndicator](/ui/page-indicator), [ParallaxHeader](/ui/parallax-header), [PinchZoom](/ui/pinch-zoom), [ReorderableList](/ui/reorderable-list).

## Test a screen

[React Native Testing Library](https://oss.callstack.com/react-native-testing-library/)
finds the components by role and name, as a screen reader does:

```bash
npm install --save-dev jest @testing-library/react-native @types/jest
npm install --save-dev @react-native/jest-preset@0.88.1 # your version of react-native
```

```tsx
// settings.test.tsx, beside app/
import { UIProvider } from "@crosstive/ui";
import { fireEvent, render, screen } from "@testing-library/react-native";
import Settings from "./app/settings";

test("changes the theme", async () => {
  await render(
    <UIProvider>
      <Settings />
    </UIProvider>,
  );
  await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
});
```

Jest has to compile the packages, and there is no device under a test, so give
it an answer for each module that the screen calls:

```js
// jest.config.js
module.exports = {
  preset: "@react-native/jest-preset",
  setupFilesAfterEnv: ["./jest.setup.js"],
  transformIgnorePatterns: [
    "node_modules/(?!(\\.pnpm|@?react-native|@react-navigation|crosstive|@crosstive)[/-]?)",
  ],
};
```

```js
// jest.setup.js: the components need the first two
jest.mock(
  "react-native-safe-area-context",
  () => require("react-native-safe-area-context/jest/mock").default,
);
jest.mock("@crosstive/haptics", () => ({ Haptics: { impact: jest.fn() } }));
jest.mock("@crosstive/kv", () => ({ Kv: { get: jest.fn(), set: jest.fn() } }));
```

A screen with a `Link` needs the router around it. Give that the files by hand:

```tsx
import { Router } from "@crosstive/router";
import * as About from "./app/about";
import * as Home from "./app/index";

const files = { "./index.tsx": Home, "./about.tsx": About };
const routes = Object.assign(
  (file: string) => files[file as keyof typeof files],
  { keys: () => Object.keys(files) },
);

// <UIProvider><Router routes={routes} /></UIProvider>
```

TypeScript knows `test` and `expect` with `"types": ["jest"]` in `tsconfig.json`.

## Next steps

- [Change the colors and the font](/ui/theming)
- [Style your own views with the theme](/ui/styling)
- [Move from CPK UI, kstyled, or an action sheet library](/ui/from-cpk-ui)
