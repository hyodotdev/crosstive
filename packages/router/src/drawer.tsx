// Apart from the other navigators: an app that has no drawer does not install
// the gesture and animation libraries one needs.

import {
  createDrawerNavigator,
  type DrawerNavigationOptions,
} from "@react-navigation/drawer";
import type { ComponentProps } from "react";

import { fileNavigator } from "./navigators";

const DrawerNavigator = createDrawerNavigator();

/** A drawer of the screens next to the layout file that renders it. */
export const Drawer = fileNavigator<
  ComponentProps<typeof DrawerNavigator.Navigator>,
  DrawerNavigationOptions
>(DrawerNavigator, "Drawer");
