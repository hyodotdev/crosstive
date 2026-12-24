// Apart from the other navigators: React Navigation still marks its native
// tabs as unstable, so `package.json` keeps to one minor version of them.

import type {
  NativeBottomTabNavigationOptions,
  NativeBottomTabNavigatorProps,
} from "@react-navigation/bottom-tabs/unstable";

import { createNativeBottomTabNavigator } from "./NativeTabsBase";
import { fileNavigator } from "./navigators";

/** The system's own tab bar, with the screens next to the layout file that renders it. */
export const NativeTabs = fileNavigator<
  NativeBottomTabNavigatorProps,
  NativeBottomTabNavigationOptions
>(createNativeBottomTabNavigator(), "NativeTabs");
