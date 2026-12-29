---
title: Move an Expo app to Crosstive
description: Turn an Expo app into a Crosstive app step by step, keep its screens and routes, and ship it as an update that keeps your users' data.
---

Your screens, your `app/` folder, and most of your libraries stay. What changes
is around them: the Expo packages, the project files, and how the app is built
and released. The app keeps its place in the stores, and an update brings the
people who use it along.

Work on a branch, and keep the Expo app releasable until the last step.

## Check that it fits first

- **Every library has to work without Expo.** One that imports `expo` or
  `expo-modules-core` does not run here. This lists the ones you have:

  ```bash
  npm ls expo expo-modules-core
  ```

  Expo's own packages have a
  [counterpart here](https://github.com/hyodotdev/crosstive/blob/main/modules/README.md#what-the-expo-sdk-has).
  For any other name in the list, look for a library
  [without the dependency](/guides/libraries#libraries-made-for-expo).

- **There is no Expo Go, dev client, or build service.** You build on your own
  computer or CI, and iOS needs a Mac.
- **The router has no API routes, and no `expo-router/ui`.** See
  [what differs](#replace-expo-router).

## 1. Update to Expo SDK 58

Crosstive needs React Native 0.88, which SDK 58 has. Follow
[Expo's upgrade guide](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/),
check that the app runs, and commit. A problem you meet after this step then
comes from the move.

## 2. Swap the packages

Remove `expo` and every `expo-*` and `@expo/*` package in your `package.json`,
in one command:

```bash
npm uninstall expo expo-constants expo-device expo-image expo-router expo-splash-screen expo-status-bar
```

Add the modules that take their place, the router, and the tools that build a
React Native app:

```bash
npx crosstive@latest add router application device image system-ui
npm install --save-dev @babel/core @babel/runtime @react-native-community/cli@20.2.0 @react-native-community/cli-platform-android@20.2.0 @react-native-community/cli-platform-ios@20.2.0 @react-native/babel-preset@0.88 @react-native/metro-config@0.88 @react-native/typescript-config@0.88
```

Expo pins some libraries to older versions. If your app has
`react-native-gesture-handler`, take 3.5 or later, which builds with
[SwiftPM](/guides/libraries#a-library-without-package-swift):

```bash
npm install react-native-gesture-handler@^3.5.1
```

The same goes for `@react-native-async-storage/async-storage`: 3.2 builds with
SwiftPM and reads what version 2 stored.

```bash
npm install @react-native-async-storage/async-storage@^3.2.1
```

An older `react-native-svg` than 15.16.2 does not build for the web here:

```bash
npm install react-native-svg@^15.16.2
```

`react-native-mmkv` builds on iOS only
[with CocoaPods](/guides/libraries#a-library-without-package-swift).

Expo's template installs `react-native-gesture-handler`,
`react-native-reanimated`, and `react-native-worklets` for every app. Remove
them when nothing in your code imports them, and you take none of the
[components that need them](/ui#animations-and-gestures).

## 3. Replace the project files

These are for an app whose routes are in `src/app/`. With `app/` at the top,
write `./app` in `App.tsx` and leave out `directory`. An app without Expo Router
keeps its own `App.tsx`, and exports the config in `metro.config.js` as it is,
without `withRouter`.

```js
// index.js
import { AppRegistry } from "react-native";
import App from "./App";
import { name } from "./crosstive.json";

AppRegistry.registerComponent(name, () => App);
```

```tsx
// App.tsx
import { DarkTheme, DefaultTheme, Router } from "@crosstive/router";
import { StatusBar, useColorScheme } from "react-native";

export default function App() {
  const dark = useColorScheme() === "dark";
  return (
    <>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <Router
        routes={require.context("./src/app")}
        theme={dark ? DarkTheme : DefaultTheme}
      />
    </>
  );
}
```

```js
// metro.config.js
const { getDefaultConfig } = require("@react-native/metro-config");
const { withRouter } = require("@crosstive/router/metro");

module.exports = withRouter(getDefaultConfig(__dirname), {
  directory: "src/app",
});
```

```js
// babel.config.js
module.exports = {
  presets: ["module:@react-native/babel-preset"],
};
```

```json
// tsconfig.json
{
  "extends": "@react-native/typescript-config",
  "compilerOptions": { "types": [] },
  "include": ["**/*.ts", "**/*.tsx"],
  "exclude": ["**/node_modules", "android", "ios", "web"]
}
```

In `package.json`, set the entry and the scripts:

```json
{
  "main": "index.js",
  "scripts": {
    "start": "react-native start",
    "ios": "crosstive run ios",
    "android": "crosstive run android",
    "web": "crosstive build web",
    "typecheck": "tsc --noEmit"
  }
}
```

### Settings Expo turned on for you

Expo's Babel preset included these. Add back only the ones the app uses:

```bash
npm install --save-dev babel-plugin-react-compiler babel-plugin-module-resolver
```

```js
// babel.config.js
module.exports = {
  presets: ["module:@react-native/babel-preset"],
  plugins: [
    // experiments.reactCompiler; goes first
    "babel-plugin-react-compiler",
    // imports such as "@/components/button"; the longer name goes first
    ["module-resolver", { alias: { "@/assets": "./assets", "@": "./src" } }],
    // react-native-reanimated; goes last
    "react-native-worklets/plugin",
  ],
};
```

Keep the import names under `compilerOptions.paths` in `tsconfig.json` too, for
the editor. Metro reads only `babel.config.js`, and after a change there it
needs `npm start -- --reset-cache`.

### Turn app.json into crosstive.json

Write `crosstive.json` with the values of `app.json`, then delete `app.json`,
`eas.json`, and `app.config.ts`. **Copy the bundle identifier and the package
name exactly.** They are what makes the next release an update of your app.

| `app.json`                                | `crosstive.json`                                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                    | `displayName`. `name` is the Xcode project's name: letters and digits                                                                                                                       |
| `version`, `orientation`                  | The same                                                                                                                                                                                    |
| `userInterfaceStyle`                      | [A line in `App.tsx`](/guides/navigation#dark-mode). Without it Expo's apps are light, and here the app follows the system                                                                  |
| `scheme`                                  | The same, in a list: `["myapp"]`                                                                                                                                                            |
| `icon`, and every other path              | The same, without the `./` in front: `assets/icon.png`                                                                                                                                      |
| `ios.bundleIdentifier`, `ios.buildNumber` | The same                                                                                                                                                                                    |
| `ios.infoPlist`, `ios.entitlements`       | The same                                                                                                                                                                                    |
| `ios.associatedDomains`                   | `com.apple.developer.associated-domains` in `ios.entitlements`                                                                                                                              |
| `ios.googleServicesFile`                  | `ios.files`                                                                                                                                                                                 |
| `android.package`, `android.versionCode`  | The same                                                                                                                                                                                    |
| `android.permissions`                     | The same, with full names such as `android.permission.CAMERA`                                                                                                                               |
| `android.adaptiveIcon`                    | The same                                                                                                                                                                                    |
| `ios.icon`                                | The same, when it is an Icon Composer file (`.icon`)                                                                                                                                        |
| `android.predictiveBackGestureEnabled`    | Leave it out: Android 16 shows the preview of going back. To turn it off, set `android:enableOnBackInvokedCallback` in [`native/android/AndroidManifest.xml`](/getting-started/native-code) |
| `web.output`                              | The same. With `static` or `server`, read [what a server can draw](/guides/web#write-pages-a-server-can-draw)                                                                               |
| `web.favicon`                             | Leave it out: the browser's tab shows `icon`                                                                                                                                                |
| `slug`, `experiments`                     | Leave them out                                                                                                                                                                              |
| `android.googleServicesFile`              | `android.files`, and the [Gradle plugin](/getting-started/native-code#recipes)                                                                                                              |
| `android.intentFilters`                   | [`native/android/AndroidManifest.xml`](/getting-started/native-code)                                                                                                                        |
| The `expo-splash-screen` plugin           | `splash`                                                                                                                                                                                    |
| The `expo-font` plugin, and `useFonts`    | `fonts`                                                                                                                                                                                     |
| A permission text in a plugin's options   | Its key in `ios.infoPlist`, such as `NSCameraUsageDescription`                                                                                                                              |
| Any other plugin                          | [Where its setup goes](/guides/libraries#when-the-library-asks-for-native-setup)                                                                                                            |

[The keys of `crosstive.json`](/cli/build#keys) describes each.

Then ask what is missing:

```bash
npx crosstive doctor
```

## 4. Change the code

The type check is your list of what is left. Each error names a file that still
imports an Expo package:

```bash
npx tsc --noEmit
```

### Replace expo-router

Change the import from `expo-router` to `@crosstive/router`. Your files keep
their names and URLs, and `Stack`, `Tabs`, `Link`, `Redirect`, `useRouter`,
`useLocalSearchParams`, `usePathname`, and `useSegments` keep theirs. These
differ:

| expo-router                                     | Here                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------- |
| `ThemeProvider` in a layout                     | `theme` of `Router` in `App.tsx`                                     |
| `import { router }`                             | `const router = useRouter()` in the component                        |
| `<Slot />`                                      | `<Stack screenOptions={{ headerShown: false }} />`                   |
| `Stack.Protected`, `Tabs.Protected`             | A [redirect in the layout](/guides/navigation#read-params)           |
| `useGlobalSearchParams`                         | `useLocalSearchParams` in the screen that has the params             |
| `router.dismissTo(href)`                        | `router.navigate(href)`                                              |
| `<Link href="https://...">`                     | `WebBrowser.open(url)` or `Linking.openURL(url)`                     |
| `./settings` and `../`                          | The full path, `/account/settings`                                   |
| `NativeTabs.Trigger` with `Label` and `Icon`    | `NativeTabs.Screen` with [`options`](/guides/navigation#native-tabs) |
| `Tabs` from `expo-router/ui`                    | `Tabs` with a `tabBar` of your own                                   |
| `+html.tsx`, `+native-intent.ts`, `name+api.ts` | Nothing. Remove them: the router stops at a name it does not know    |

### Replace the rest

| Expo                                                 | Here                                                                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SplashScreen.preventAutoHideAsync()`, `hideAsync()` | [`SystemUi.keepLaunchScreen()`](/modules/system-ui), `hideLaunchScreen()`                                                                                                       |
| `<StatusBar style="auto" />`                         | React Native's `StatusBar`                                                                                                                                                      |
| `expo-image` with `require("./logo.png")`            | React Native's `Image`, or [`assetUri`](/modules/image#a-picture-of-the-app). `Image` takes the file's height when the style has none: with `aspectRatio`, add `height: "auto"` |
| `Constants.expoConfig.version`                       | [`Application.version()`](/modules/application). In a page a server draws: `import { version } from "./crosstive.json"`                                                         |
| `Constants.expoConfig.extra`                         | A file of your own that exports the values                                                                                                                                      |
| `Linking.createURL("path")`                          | The URL itself: `myapp://path`                                                                                                                                                  |
| `SymbolView` with an `android` name                  | [`SymbolView`](/modules/symbols#an-icon-for-every-platform) on iOS, with `colors={[color]}` for `tintColor`, and a picture of your own elsewhere                                |
| `useFonts`                                           | Nothing to load: `fonts` are in the app when it starts                                                                                                                          |
| `@expo/vector-icons`                                 | [`Icon`](/ui/icon) of `@crosstive/ui`, or a font of your own in `fonts`                                                                                                         |
| `@expo/react-native-action-sheet`                    | [`ActionSheet`](/ui/action-sheet) of `@crosstive/ui`; [see how it changes](/ui/from-cpk-ui#6-replace-the-action-sheet)                                                          |
| `process.env.EXPO_OS`                                | `Platform.OS`                                                                                                                                                                   |
| `process.env.EXPO_PUBLIC_...`                        | [See below](#keep-expo-public-variables)                                                                                                                                        |
| `global.css`, `*.module.css`                         | `StyleSheet`; what only the web needs goes in a `.web.tsx` file. Metro here takes no CSS files                                                                                  |

A module's page has a **Coming from** section where its calls differ much, such
as [Camera](/modules/camera#coming-from-expo-camera),
[Sqlite](/modules/sqlite#coming-from-expo-sqlite), and
[Updates](/modules/updates#coming-from-expo).

### Keep EXPO_PUBLIC variables

Expo reads `.env` and writes the values into your JavaScript. To keep that,
install the plugin that does the second half:

```bash
npm install --save-dev babel-plugin-transform-inline-environment-variables
```

Read the file in `metro.config.js`, and let Metro compile again when a value
changes:

```js
// metro.config.js
const { existsSync } = require("node:fs");
const path = require("node:path");
const { getDefaultConfig } = require("@react-native/metro-config");
const { withRouter } = require("@crosstive/router/metro");

const env = path.join(__dirname, ".env");
if (existsSync(env)) process.loadEnvFile(env);

const config = getDefaultConfig(__dirname);
config.cacheVersion = JSON.stringify(
  Object.entries(process.env).filter(([name]) =>
    name.startsWith("EXPO_PUBLIC_"),
  ),
);

module.exports = withRouter(config, { directory: "src/app" });
```

Then add the plugin to the ones in `babel.config.js`:

```js
// babel.config.js
const names = Object.keys(process.env).filter((name) =>
  name.startsWith("EXPO_PUBLIC_"),
);

module.exports = {
  presets: ["module:@react-native/babel-preset"],
  plugins: [["transform-inline-environment-variables", { include: names }]],
};
```

```ts
// env.d.ts
declare const process: { env: Record<string, string | undefined> };
```

A variable set in the shell wins over the file, which is how a release build
gets other values. Only `.env` is read, not `.env.local` or
`.env.production`.

When EAS keeps the values, download them on the branch that still has the Expo
app, because the command reads `app.json`:

```bash
npx eas-cli env:pull production --path .env
```

## 5. Run it

```bash
npm run ios
npm run android
```

The first build writes `ios/` and `android/`. When the app had these folders,
from `expo prebuild` or by hand, move what you changed there into
`crosstive.json` and [`native/`](/getting-started/native-code) first, and delete
them: a build does not touch a folder it did not create.

Then look at what a type check cannot see: the launch screen, fonts, icons in
dark mode, permission questions, a link that opens the app, and sign-in.

## 6. Keep what your users have stored

An update keeps the app's storage, so the old data is still there. Read it from
its new place once:

| The Expo app used                                | What to do                                                                             |
| ------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `expo-secure-store`                              | [`SecureStore.importFromExpo(key)`](/modules/secure-store#replacing-expo-secure-store) |
| `expo-sqlite`                                    | [Import the old file](/modules/sqlite#coming-from-expo-sqlite)                         |
| `expo-file-system`, `Paths.document`             | Read the files from the old folder, below                                              |
| AsyncStorage, MMKV, or another library's storage | Keep the library. It is not Expo's, and it finds its data                              |
| `expo-notifications`                             | [Schedule the notifications again](#schedule-notifications-again)                      |

`FileSystem.documentDirectory()` is a different folder from the one
`expo-file-system` wrote to. This moves a file over:

```ts
import { FileSystem } from "@crosstive/file-system";
import { Platform } from "react-native";

const OLD = Platform.OS === "ios" ? "../../../../Documents/" : "../../";

/** Moves a file of the Expo app, such as "notes.json", to the new folder. */
export async function moveFromExpo(name: string): Promise<void> {
  const documents = FileSystem.documentDirectory();
  const old = documents + OLD + name;
  if ((await FileSystem.info(old)) !== null) {
    await FileSystem.rename(old, documents + name);
  }
}
```

### Schedule notifications again

After the update, Android no longer shows what the Expo app scheduled, and iOS
still does. Cancel what is left, so that nobody is reminded twice, then
schedule yours. Do it once, when the updated app first starts:

```ts
import { Notifications } from "@crosstive/notifications";

export async function cancelFromExpo(): Promise<void> {
  for (const id of await Notifications.scheduled()) {
    await Notifications.cancel(id);
  }
}
```

### Test the update

Test this step with the version that is in the store: install it, sign in, save
something, then install the new build over it. A fresh install shows nothing of
it.

## 7. Release it as an update

The `eas-cli` commands below read `app.json` and `eas.json`. Run them on the
branch that still has the Expo app.

- **Android signing.** Google Play takes the update only with the upload key you
  use today. When EAS keeps it, run `npx eas-cli credentials -p android`, choose
  `credentials.json`, download it, and
  [set it in `crosstive.json`](/cli/build#the-android-release-key).
- **iOS signing.** Set `ios.teamId` to the team that owns the app. Xcode makes
  the certificates and profiles.
- **Numbers.** `ios.buildNumber` and `android.versionCode` have to be higher
  than the last upload. When EAS counted them, read the last one with
  `npx eas-cli build:version:get`.
- **Push messages.** An `ExponentPushToken` belongs to Expo's push service. Send
  through Firebase or Apple instead, and have the updated app register the new
  address with your server; see
  [remote notifications](/modules/notifications#remote-notifications). Keep the
  old sender for people who have not updated yet.
- **Updates without the store.** EAS Update reaches only the old builds. For the
  new ones, set up [Updates](/modules/updates) before you release.

[Build for the stores](/getting-started/release) has the commands. Release to a
test track first, and install it over the store version once more.
