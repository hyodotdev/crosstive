import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import type { BottomTabNavigationOptions } from "@react-navigation/bottom-tabs";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import {
  Children,
  createElement,
  isValidElement,
  useContext,
  useLayoutEffect,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";

import { Platform } from "react-native";

import {
  LayoutContext,
  routeComponent,
  ServerPageContext,
  useRoutes,
  type RouteFiles,
} from "./context";
import type { ScreenName } from "./href";
import { RouteError, stackTitle, type RouteNode } from "./tree";

type ScreenProps<Options> = {
  /** The screen's file name in this folder: `index`, `[id]`, `(tabs)`. */
  name?: ScreenName;
  options?: Options;
};

/**
 * Inside a layout, sets the options of the screen called `name`. Inside a
 * screen, without `name`, sets that screen's own options.
 */
function Screen<Options extends object>({
  name,
  options,
}: ScreenProps<Options>): null {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const page = useContext(ServerPageContext);
  if (page && focused && name === undefined && options && "title" in options) {
    page.title = options.title as string | undefined;
  }
  useLayoutEffect(() => {
    if (name === undefined && options) {
      navigation.setOptions(wholeOwnLabel(options));
    }
  }, [name, navigation, options]);
  return null;
}

// One component per route file, so a screen keeps its state across renders.
const components = new WeakMap<RouteFiles, Map<string, ComponentType>>();

function screenComponent(files: RouteFiles, node: RouteNode): ComponentType {
  let cache = components.get(files);
  if (!cache) {
    cache = new Map();
    components.set(files, cache);
  }
  let component = cache.get(node.id);
  if (!component) {
    const { id, file, children } = node;
    const RouteScreen = () =>
      file ? createElement(routeComponent(files, file)) : createElement(Stack);
    const RouteLayout = () =>
      createElement(
        LayoutContext.Provider,
        { value: id },
        createElement(RouteScreen),
      );
    const RouteContent = children ? RouteLayout : RouteScreen;
    component = id === "" ? RouteContent : onceInFront(RouteContent);
    cache.set(node.id, component);
  }
  return component;
}

/**
 * On the web, draws a screen only once it has been in front: a page opened by
 * its URL has the start screen underneath, which is not part of that page.
 */
function onceInFront(Content: ComponentType): ComponentType {
  if (Platform.OS !== "web") return Content;
  return function ScreenOnceInFront() {
    const focused = useIsFocused();
    const [opened, setOpened] = useState(focused);
    if (focused && !opened) setOpened(true);
    return opened ? createElement(Content) : null;
  };
}

/** The root navigator: `app/_layout.tsx`, or a stack when there is none. */
export function RootLayout(): ReactElement {
  const { files, nodes } = useRoutes();
  return createElement(screenComponent(files, nodes.get("") as RouteNode));
}

type Declared<Options> = Map<string, Options | undefined>;

/** The screens of the nearest layout, the ones named in `children` first. */
function useScreens<Options>(
  children: ReactNode,
  navigator: string,
): { nodes: RouteNode[]; declared: Declared<Options> } {
  const { nodes } = useRoutes();
  const id = useContext(LayoutContext);
  const layout = id === null ? undefined : nodes.get(id);
  if (!layout?.children) {
    throw new RouteError(`<${navigator}> belongs in a _layout file.`);
  }
  const declared: Declared<Options> = new Map();
  Children.forEach(children, (child) => {
    if (!isValidElement<ScreenProps<Options>>(child) || child.type !== Screen) {
      throw new RouteError(
        `<${navigator}> takes only <${navigator}.Screen> children.`,
      );
    }
    const { name, options } = child.props;
    if (!layout.children?.some((node) => node.name === name)) {
      const known = layout.children?.map((node) => node.name).join(", ");
      throw new RouteError(
        `<${navigator}.Screen name="${name}"> matches no file next to app/${layout.file?.replace(/^\.\//, "") ?? "_layout"}. Screens here: ${known}.`,
      );
    }
    declared.set(name as string, options);
  });
  const named = [...declared.keys()];
  const position = (node: RouteNode) => {
    const index = named.indexOf(node.name);
    return index === -1 ? named.length : index;
  };
  // A stable sort keeps the start screen first among the unnamed ones.
  const ordered = [...layout.children].sort(
    (a, b) => position(a) - position(b),
  );
  return { nodes: ordered, declared };
}

type Navigator = {
  Navigator: ComponentType<any>;
  Screen: ComponentType<any>;
};

/**
 * A navigator whose screens are the files next to the layout that renders it.
 * `Props` are the ones of React Navigation's navigator `Base`.
 */
export function fileNavigator<Props, Options extends object>(
  Base: Navigator,
  displayName: string,
  defaults?: (node: RouteNode) => Options | undefined,
) {
  type LayoutProps = Omit<Props, "children" | "id" | "initialRouteName"> & {
    children?: ReactNode;
  };
  function Layout({ children, ...props }: LayoutProps): ReactElement {
    const { files } = useRoutes();
    const { nodes, declared } = useScreens<Options>(children, displayName);
    return (
      <Base.Navigator {...props}>
        {nodes.map((node) => (
          <Base.Screen
            key={node.name}
            name={node.name}
            component={screenComponent(files, node)}
            options={{
              ...defaults?.(node),
              ...wholeOwnLabel(declared.get(node.name)),
            }}
          />
        ))}
      </Base.Navigator>
    );
  }
  Layout.displayName = displayName;
  Layout.Screen = Screen as (props: ScreenProps<Options>) => null;
  return Layout;
}

const NativeStack = createNativeStackNavigator();

/** A native stack of the screens next to the layout file that renders it. */
export const Stack = fileNavigator<
  ComponentProps<typeof NativeStack.Navigator>,
  NativeStackNavigationOptions
>(NativeStack, "Stack", ({ name }) => stackTitle(name));

const BottomTabs = createBottomTabNavigator();
type BottomTabsProps = ComponentProps<typeof BottomTabs.Navigator>;

/** Leaves the place of an icon empty; React Navigation draws a box there. */
const defaultOptions: BottomTabNavigationOptions = {
  tabBarIcon: () => null,
};

/**
 * The bar is 2 points too low for a browser's line height, which cut the foot
 * of letters such as "g". An app's own label style is laid over this one.
 */
function wholeLabels(
  options: BottomTabNavigationOptions = {},
): BottomTabNavigationOptions {
  if (Platform.OS !== "web") return options;
  return {
    ...options,
    tabBarLabelStyle: [{ flexShrink: 0 }, options.tabBarLabelStyle],
  };
}

/** The options of one screen: only a style of its own replaces that of the bar. */
function wholeOwnLabel<Options extends BottomTabNavigationOptions | undefined>(
  options: Options,
): Options | BottomTabNavigationOptions {
  return options?.tabBarLabelStyle ? wholeLabels(options) : options;
}

function TabsNavigator({ screenOptions, ...props }: BottomTabsProps) {
  return (
    <BottomTabs.Navigator
      {...props}
      screenOptions={
        typeof screenOptions === "function"
          ? (screen) => ({
              ...defaultOptions,
              ...wholeLabels(screenOptions(screen)),
            })
          : { ...defaultOptions, ...wholeLabels(screenOptions) }
      }
    />
  );
}

/** Bottom tabs of the screens next to the layout file that renders it. */
export const Tabs = fileNavigator<BottomTabsProps, BottomTabNavigationOptions>(
  { ...BottomTabs, Navigator: TabsNavigator },
  "Tabs",
);
