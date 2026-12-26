---
title: Add screens and navigation
description: Each file under app/ is a screen at the URL of its path. Add stacks, tabs, a drawer, params, and links that are checked as you type.
---

A new app has `@crosstive/router` set up: each file under `app/` is a screen,
and its path is its URL. You add a file to add a screen. The router is
[React Navigation](https://reactnavigation.org) underneath, so its options
and its native stack are the ones you may already know.

## Add a screen

Create `app/about.tsx` with a default export:

```tsx
import { Text } from "react-native";

export default function About() {
  return <Text>About this app</Text>;
}
```

Link to it from `app/index.tsx`:

```tsx
import { Link } from "@crosstive/router";

<Link href="/about">About</Link>;
```

Save both files. The running app shows the link, and pressing it opens the
new screen with a back button. You run no command.

## How files become URLs

| File                      | URL             | Notes                                                |
| ------------------------- | --------------- | ---------------------------------------------------- |
| `app/index.tsx`           | `/`             | The first screen                                     |
| `app/about.tsx`           | `/about`        |                                                      |
| `app/items/index.tsx`     | `/items`        |                                                      |
| `app/items/[id].tsx`      | `/items/42`     | `id` is a param                                      |
| `app/docs/[...path].tsx`  | `/docs/a/b`     | `path` is the rest of the URL: `["a", "b"]`          |
| `app/(tabs)/settings.tsx` | `/settings`     | A folder in parentheses adds nothing to the URL      |
| `app/+not-found.tsx`      | Every other URL | Optional. Its title is "Not found" until you set one |
| `app/_layout.tsx`         | None            | The navigator of the screens in its folder           |
| `app/items/row.test.tsx`  | None            | A name with a second dot is not a screen             |

Two files that answer the same URL stop the app with an error that names
both. When a URL fits several files, the most specific one opens:
`docs/new.tsx`, then `docs/[id].tsx`, then `docs/[...path].tsx`. A
`[...path]` screen needs at least one segment, so `/docs` is
`docs/index.tsx`.

Every other source file under `app/` is a screen and needs a default export,
so keep components, hooks, and stores outside it, for example in
`components/` beside `App.tsx`.

## Choose the navigator

A `_layout.tsx` file draws the navigator for the screens in its folder.
Without `app/_layout.tsx` the app gets a stack. Write one to set titles and
options:

```tsx
import { Stack } from "@crosstive/router";

export default function Layout() {
  return (
    <Stack screenOptions={{ headerTintColor: "tomato" }}>
      <Stack.Screen name="index" options={{ title: "Home" }} />
      <Stack.Screen name="items/[id]" options={{ presentation: "modal" }} />
    </Stack>
  );
}
```

`name` is the file's path below the layout, without the extension. A
`Stack.Screen` is needed only for a screen whose options you set. The options
are React Navigation's
[native stack options](https://reactnavigation.org/docs/native-stack-navigator#options).

A screen can also set its own options, which is how a title follows data:

```tsx
import { Stack, useLocalSearchParams } from "@crosstive/router";

export default function Item() {
  const { id } = useLocalSearchParams<"/items/[id]">();
  return (
    <>
      <Stack.Screen options={{ title: `Item ${id}` }} />
      {/* ... */}
    </>
  );
}
```

## Open a screen in a sheet

With `presentation: "formSheet"` a screen comes up from the bottom, in the
system's own sheet, and the user pulls it down to close it:

```tsx
import { Stack } from "@crosstive/router";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen
        name="share"
        options={{
          presentation: "formSheet",
          headerShown: false,
          sheetAllowedDetents: "fitToContents",
          sheetGrabberVisible: true,
        }}
      />
    </Stack>
  );
}
```

`sheetAllowedDetents` is the sheet's height: that of its content, or the parts
of the screen where it can rest, such as `[0.5, 1]`. Do not give the content
of a `fitToContents` sheet `flex: 1`, which has no height of its own. Open and
close it like any screen, with `router.push("/share")` and `router.back()`. In
a browser it is a page like the others.

## Tabs

Put the tab screens in a folder with its own layout. Parentheses keep the
folder out of the URL:

```text
app/
  _layout.tsx          Stack
  (tabs)/
    _layout.tsx        Tabs
    index.tsx          /
    settings.tsx       /settings
  items/[id].tsx       /items/42, opens above the tabs
```

```tsx
// app/(tabs)/_layout.tsx
import { Tabs } from "@crosstive/router";

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="settings" options={{ title: "Settings" }} />
    </Tabs>
  );
}
```

```tsx
// app/_layout.tsx
import { Stack } from "@crosstive/router";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
}
```

Tabs appear in the order of the `Tabs.Screen` elements, then the rest by
name. Hide the stack's header over the tabs as above, or the screen shows two
headers.

`tabBarIcon` draws an icon over the title. A picture of your app takes the
color and the size that the bar gives it:

```tsx
<Tabs.Screen
  name="index"
  options={{
    title: "Home",
    tabBarIcon: ({ color, size }) => (
      <Image
        source={require("../../assets/home.png")}
        style={{ width: size, height: size, tintColor: color }}
      />
    ),
  }}
/>
```

The other options are React Navigation's
[bottom tab options](https://reactnavigation.org/docs/bottom-tab-navigator#options).

## Native tabs

`Tabs` are drawn in JavaScript, so they look the same everywhere and every part
can be replaced. `NativeTabs` is the tab bar of the system instead: Liquid
Glass on iOS 26, Material on Android, a second tap that scrolls to the top, and
the sidebar on iPad. Only the import and the icons differ:

```tsx
// app/(tabs)/_layout.tsx
import { NativeTabs } from "@crosstive/router/native-tabs";
import { Platform } from "react-native";

export default function TabsLayout() {
  return (
    <NativeTabs>
      <NativeTabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: Platform.select({
            ios: { type: "sfSymbol", name: "house" },
            default: {
              type: "image",
              source: require("../../assets/home.png"),
            },
          }),
        }}
      />
      <NativeTabs.Screen
        name="settings"
        options={{ title: "Settings", tabBarBadge: 3 }}
      />
    </NativeTabs>
  );
}
```

- **An icon is a picture or, on iOS, an
  [SF Symbol](https://developer.apple.com/sf-symbols/)**, not a component. A
  picture takes the color of the bar; `tinted: false` keeps its own. iOS draws
  it at its own size, so save it at 24 × 24 with `@2x` and `@3x` files beside it.
- **A tab has no header of its own.** Put a `Stack` layout in the tab's folder
  for one, as `app/(tabs)/items/_layout.tsx`, or set `headerShown: true`.
- **Content runs under the bar.** A list or scroll view at the top of a screen
  gets the space below it by itself on iOS; elsewhere use the safe area.
- **A browser has no tab bar of its own**, so there `NativeTabs` draws the one
  of `Tabs`. Title, label, badge, colors, and picture icons carry over.

The options are React Navigation's
[native bottom tab options](https://reactnavigation.org/docs/native-bottom-tab-navigator#options).
It calls this navigator unstable, so an update of the router may rename one.

## A drawer

A drawer needs the gesture and animation libraries, which only an app that
uses one installs:

```bash
npm install @react-navigation/drawer react-native-gesture-handler react-native-reanimated react-native-worklets
```

Add the plugin that compiles animations to `babel.config.js`, last in the
list, and run the app again, because the libraries are native code:

```js
module.exports = {
  presets: ["module:@react-native/babel-preset"],
  plugins: ["react-native-worklets/plugin"],
};
```

`Drawer` has its own entry, and works like `Tabs`:

```tsx
// app/menu/_layout.tsx
import { Drawer } from "@crosstive/router/drawer";

export default function MenuLayout() {
  return (
    <Drawer>
      <Drawer.Screen name="index" options={{ title: "Inbox" }} />
      <Drawer.Screen name="archive" options={{ title: "Archive" }} />
    </Drawer>
  );
}
```

Inside a stack, hide the stack's header over the drawer, as for
[tabs](#tabs). The options are React Navigation's
[drawer options](https://reactnavigation.org/docs/drawer-navigator#options).

## Move between screens

`Link` is text that opens a screen. `useRouter` does the same from code:

```tsx
import { Link, useRouter } from "@crosstive/router";

const router = useRouter();

<Link href="/items/42">Open</Link>;

router.push("/items/42");
router.push({ pathname: "/items/[id]", params: { id: 42, tab: "reviews" } });
```

| Call                       | What it does                                                             |
| -------------------------- | ------------------------------------------------------------------------ |
| `router.navigate(href)`    | Goes to the screen: back to it when it is open below, otherwise opens it |
| `router.push(href)`        | Opens the screen on top, even when the same screen is in front           |
| `router.replace(href)`     | Opens the screen in place of the one in front                            |
| `router.back()`            | Closes the screen in front; does nothing when there is none to return to |
| `router.canGoBack()`       | Whether `back` has a screen to return to                                 |
| `router.setParams(params)` | Changes the params of the screen in front                                |

`Link` takes `replace` or `push` to choose between them, and every `Text`
prop. A path starts with `/`. A path no file answers throws an error, or
opens `app/+not-found.tsx` when the app has one.

To make something other than text the link, such as a button, pass it as the
one child with `asChild`. The child gets the press, and on the web it is the
`<a>`:

```tsx
<Link href="/items/42" asChild>
  <Pressable style={styles.button}>
    <Text>Open</Text>
  </Pressable>
</Link>
```

Inside tabs, `push` and `replace` switch to the tab: tabs hold one screen
each. `<Redirect href="/sign-in" />` replaces the screen that renders it,
which is how a screen sends a signed-out user away.

## Paths are checked

`href` is checked against your files. An editor completes it, and a path no
file answers does not compile:

```tsx
<Link href="/setings">Settings</Link>
// Type '"/setings"' is not assignable to type 'ExistingRoute<"/setings">'.
```

A value inside a path works: `/items/${id}` fits `app/items/[id].tsx`. An
`href` object is checked too, with its params: `{ pathname: "/items/[id]" }`
without an `id` does not compile. So is the `name` of a `Stack.Screen`.

The paths are listed in `crosstive-routes.d.ts`, beside `App.tsx`. Metro
writes it when it starts and each time a file under `app/` is added, moved, or
removed. Commit it, so the check also runs where Metro does not, such as a CI.

Do two things where a path is not a literal:

- Type a variable that holds a path as `Href`, which `@crosstive/router`
  exports.
- Convert a path that comes from outside the app, such as a push message:
  `router.push(path as Href)`. A path no file answers still throws an error, or
  opens `app/+not-found.tsx`.

## Read params

`useLocalSearchParams` returns the `[name]` parts of the path and the query
string of the screen that calls it. Name the screen's path to have them typed.
`/items/42?tab=reviews` gives:

```tsx
const { id, tab } = useLocalSearchParams<"/items/[id]", { tab?: string }>();
// id is "42", tab is "reviews"
```

The second type is the query string, and optional. A value is a string. A
`[...name]` part and a name the query repeats are arrays of strings.

Four more hooks say where the user is:

| Hook                | What it returns                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `usePathname()`     | The path of the screen in front: `/items/42`                                                                              |
| `useSegments()`     | The folders and file of the screen in front, as the files write them: `["(tabs)", "items", "[id]"]`; `index` adds nothing |
| `useIsFocused()`    | Whether the screen that calls it is in front                                                                              |
| `useHeaderHeight()` | The height of the header above the screen that calls it, to offset a keyboard or a transparent header                     |

`useSegments` answers which part of the app is open. A root layout uses it to
keep a signed-out user in the `(auth)` folder:

```tsx
// app/_layout.tsx
import { Stack, useRouter, useSegments } from "@crosstive/router";
import { useEffect } from "react";

export default function Layout() {
  const router = useRouter();
  const [group] = useSegments();
  const signedIn = false; // your session

  useEffect(() => {
    if (!signedIn && group !== "(auth)") router.replace("/sign-in");
    if (signedIn && group === "(auth)") router.replace("/");
  }, [router, signedIn, group]);

  return <Stack />;
}
```

## Open a screen from a link

Declare the app's URL scheme in `crosstive.json` and run the app again:

```json
{ "name": "MyApp", "scheme": ["myapp"] }
```

`myapp://items/42` is now a deep link: it opens `app/items/[id].tsx` with `id` set to `"42"`,
above the first screen so back has somewhere to go. You write no linking
table. Try it without leaving the terminal:

```bash
xcrun simctl openurl booted "myapp://items/42"
```

```bash
adb shell am start -a android.intent.action.VIEW -d "myapp://items/42"
```

Links from a website to the app, universal links on iOS and app links on
Android, also need the domain: `com.apple.developer.associated-domains` under
`ios.entitlements`, and an intent filter in
[`native/android/AndroidManifest.xml`](/getting-started/native-code#change-the-android-manifest).
The router then opens `https://example.com/items/42` as `/items/42`.

## On the web

The same files run in a browser, and the address bar follows the screen:
`app/items/[id].tsx` is `/items/42`, and `Link` is an `<a>`. The build can also
write each page as HTML; see [Run on the web](/guides/web#choose-what-the-build-writes).

The `title` option of the screen in front is the title of the page. `Head`
adds other tags to the page's `<head>` while its screen is in front, and does
nothing on a phone:

```tsx
import { Head } from "@crosstive/router";

<Head>
  <meta name="description" content="What this page is about" />
</Head>;
```

## Wrap the app

`App.tsx` renders the router, so providers go around it there:

```tsx
import { DarkTheme, DefaultTheme, Router } from "@crosstive/router";
import { StatusBar, useColorScheme } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

export default function App() {
  const dark = useColorScheme() === "dark";
  return (
    <SafeAreaProvider>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <Router
        routes={require.context("./app")}
        theme={dark ? DarkTheme : DefaultTheme}
      />
    </SafeAreaProvider>
  );
}
```

`routes` names the folder. `theme` is a React Navigation
[theme](https://reactnavigation.org/docs/themes), which colors the headers, the
bars, and the background.

### Dark mode

A new app follows the system, as above. The clock and the icons at the top of
the screen take their color from `theme` on iOS, and from `StatusBar` on
Android, which otherwise draws them in white at all times. On iOS this needs
`UIViewControllerBasedStatusBarAppearance` to be `true` in `Info.plist`. A
Crosstive build sets it; in a project you keep by hand, set it yourself. The text of your
screens is yours: a `Text` without a color is black, also in dark mode.

An app that has only one look sets that theme and the matching `barStyle`:
`DefaultTheme` with `"dark-content"`, or `DarkTheme` with `"light-content"`. Tell
the system too, so that alerts, and the keyboard of iOS, match:

```tsx
// App.tsx
import { Appearance, Platform } from "react-native";

if (Platform.OS !== "web") Appearance.setColorScheme("dark");
```

To let people choose, call it again with their choice. With
[Crosstive UI](/ui/theming#let-people-choose-light-or-dark), `changeThemeType`
tells the system for you.

## Add the router to an app that has none

```bash
npx crosstive add router
npm install
```

It also adds `react-native-screens` and `react-native-safe-area-context`, which
draw the screens, when your app has none.

1. Put `withRouter` around the config in `metro.config.js`. It lets Metro list
   the route files and writes `crosstive-routes.d.ts`:

   ```js
   const { getDefaultConfig } = require("@react-native/metro-config");
   const { withRouter } = require("@crosstive/router/metro");

   module.exports = withRouter(getDefaultConfig(__dirname));
   ```

   For a folder other than `app/`, pass its name:
   `withRouter(config, { directory: "src/app" })`.

2. Render `<Router routes={require.context("./app")} />` from `App.tsx`.
3. Move the first screen to `app/index.tsx`.
4. Restart Metro and run the app again: `react-native-screens` is native code.

## What is not here yet

A path is always the full one from `/`; there is no relative path. A server
renders pages but does not load their data; see
[Run on the web](/guides/web#load-data).

For a navigator of your own, use React Navigation's API next to
the router: `useNavigation` and `useFocusEffect` are exported from
`@crosstive/router`. An app that wants no file routes can delete `app/` and
`crosstive-routes.d.ts`, take `withRouter` out of `metro.config.js`, and render
its own `NavigationContainer` in `App.tsx`.
