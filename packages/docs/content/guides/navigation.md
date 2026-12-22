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

| File                      | URL             | Notes                                           |
| ------------------------- | --------------- | ----------------------------------------------- |
| `app/index.tsx`           | `/`             | The first screen                                |
| `app/about.tsx`           | `/about`        |                                                 |
| `app/items/index.tsx`     | `/items`        |                                                 |
| `app/items/[id].tsx`      | `/items/42`     | `id` is a param                                 |
| `app/docs/[...path].tsx`  | `/docs/a/b`     | `path` is the rest of the URL: `["a", "b"]`     |
| `app/(tabs)/settings.tsx` | `/settings`     | A folder in parentheses adds nothing to the URL |
| `app/+not-found.tsx`      | Every other URL | Optional                                        |
| `app/_layout.tsx`         | None            | The navigator of the screens in its folder      |
| `app/items/row.test.tsx`  | None            | A name with a second dot is not a screen        |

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
headers. The options are React Navigation's
[bottom tab options](https://reactnavigation.org/docs/bottom-tab-navigator#options).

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

The options are React Navigation's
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
`usePathname()` returns the path of
the screen in front, such as `/items/42`.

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
import { DarkTheme, Router } from "@crosstive/router";
import { SafeAreaProvider } from "react-native-safe-area-context";

export default function App() {
  return (
    <SafeAreaProvider>
      <Router routes={require.context("./app")} theme={DarkTheme} />
    </SafeAreaProvider>
  );
}
```

`routes` names the folder; `theme` is a React Navigation
[theme](https://reactnavigation.org/docs/themes).

## Add the router to an app that has none

```bash
npm install @crosstive/router react-native-screens react-native-safe-area-context
```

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
