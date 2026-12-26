import {
  BottomTabView,
  type BottomTabNavigationOptions,
} from "@react-navigation/bottom-tabs";
import type {
  NativeBottomTabNavigationEventMap,
  NativeBottomTabNavigationOptions,
  NativeBottomTabNavigatorProps,
} from "@react-navigation/bottom-tabs/unstable";
import {
  createNavigatorFactory,
  TabRouter,
  useNavigationBuilder,
  type ParamListBase,
  type TabActionHelpers,
  type TabNavigationState,
  type TabRouterOptions,
} from "@react-navigation/native";
import type { ComponentProps } from "react";
import { Image } from "react-native";

type ViewProps = ComponentProps<typeof BottomTabView>;

/** A picture as the icon. An SF Symbol exists on Apple's platforms only. */
function drawIcon(
  tabBarIcon: NonNullable<NativeBottomTabNavigationOptions["tabBarIcon"]>,
): BottomTabNavigationOptions["tabBarIcon"] {
  return ({ focused, color, size }) => {
    const icon =
      typeof tabBarIcon === "function" ? tabBarIcon({ focused }) : tabBarIcon;
    if (icon.type !== "image") return null;
    const tint = icon.tinted === false ? undefined : { tintColor: color };
    return (
      <Image
        source={icon.source}
        style={[{ width: size, height: size }, tint]}
      />
    );
  };
}

/** The options both kinds of tabs have, in the words of the one that JavaScript draws. */
function webOptions(
  options: NativeBottomTabNavigationOptions,
): BottomTabNavigationOptions {
  const { backgroundColor, display } = options.tabBarStyle ?? {};
  return {
    title: options.title,
    headerShown: options.headerShown ?? false,
    tabBarLabel: options.tabBarLabel,
    tabBarLabelStyle: [{ flexShrink: 0 }, options.tabBarLabelStyle],
    // A native tab without an icon shows none; `Tabs` would draw a placeholder.
    tabBarIcon: options.tabBarIcon ? drawIcon(options.tabBarIcon) : () => null,
    tabBarBadge: options.tabBarBadge,
    tabBarBadgeStyle: options.tabBarBadgeStyle,
    tabBarActiveTintColor: options.tabBarActiveTintColor as string | undefined,
    tabBarInactiveTintColor: options.tabBarInactiveTintColor as
      string | undefined,
    tabBarStyle: { backgroundColor, display },
    lazy: options.lazy,
    popToTopOnBlur: options.popToTopOnBlur,
  };
}

/** Browsers have no tab bar of their own, so the one of `Tabs` stands in. */
function WebTabs(props: NativeBottomTabNavigatorProps) {
  const { state, navigation, descriptors, render } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    NativeBottomTabNavigationOptions,
    NativeBottomTabNavigationEventMap
  >(TabRouter, props);
  const drawn = Object.fromEntries(
    Object.entries(descriptors).map(([key, descriptor]) => [
      key,
      { ...descriptor, options: webOptions(descriptor.options) },
    ]),
  );
  return render(
    <BottomTabView
      state={state}
      navigation={navigation as unknown as ViewProps["navigation"]}
      descriptors={drawn as unknown as ViewProps["descriptors"]}
    />,
  );
}

export const createNativeBottomTabNavigator = createNavigatorFactory(WebTabs);
