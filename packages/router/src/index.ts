export { Link, Redirect, type LinkProps } from "./Link";
export { Router } from "./Router";
export { Head } from "./Head";
export type { GenerateStaticParams, Href, Route, RouteParams } from "./href";
export {
  useLocalSearchParams,
  useNavigation,
  usePathname,
  useRouter,
  useSegments,
  type RouterActions,
} from "./hooks";
export { Stack, Tabs } from "./navigators";
export { RouteError } from "./tree";
export {
  DarkTheme,
  DefaultTheme,
  useFocusEffect,
  useIsFocused,
  type Theme,
} from "@react-navigation/native";

export { useHeaderHeight } from "@react-navigation/elements";

/** The app's routes. `withRouter` lists them in `crosstive-routes.d.ts`. */
export interface RouteTable {}

/** The names its layouts give the app's screens, listed in the same file. */
export interface ScreenTable {}

declare global {
  interface NodeRequire {
    /**
     * Every file under `directory`, loaded by its path. Metro fills it in at
     * build time, so both arguments must be literals.
     */
    context(directory: string): { (key: string): unknown; keys(): string[] };
  }
}
