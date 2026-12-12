import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import {
  cloneElement,
  useCallback,
  useContext,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Platform,
  Text,
  type GestureResponderEvent,
  type Role,
  type TextProps,
} from "react-native";

import { ServerPageContext } from "./context";
import { useRouter } from "./hooks";
import type { ExistingRoute, Href, PathHint } from "./href";
import { hrefPath } from "./routes";
import { RouteError } from "./tree";

type Press = (event: GestureResponderEvent) => void;

type LinkOptions = {
  /** Opens the screen in place of the current one. */
  replace?: boolean;
  /** Opens the screen on top even when the same screen is in front. */
  push?: boolean;
  /** Runs before the move; `event.preventDefault()` cancels it. */
  onPress?: Press;
};

type TextLink = Omit<TextProps, "onPress"> & { asChild?: false };

type ChildLink = {
  /** Makes the one child the link, such as a `Pressable`, instead of a `Text`. */
  asChild: true;
  children: ReactElement<{ onPress?: Press | null; role?: Role }>;
};

export type LinkProps<P extends PathHint> = LinkOptions &
  (TextLink | ChildLink) & {
    /** Where the link goes: `/items/42`. */
    href: ExistingRoute<P>;
  };

/** Whether a click on the web asks the browser for a new tab or window. */
function opensElsewhere(event: GestureResponderEvent): boolean {
  const click = event as unknown as {
    metaKey?: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    button?: number;
  };
  return Boolean(
    click.metaKey ||
    click.altKey ||
    click.ctrlKey ||
    click.shiftKey ||
    (click.button !== undefined && click.button !== 0),
  );
}

/**
 * Text that opens a screen when pressed, or with `asChild` its one child. On
 * the web it is an `<a>`.
 */
export function Link<const P extends PathHint>({
  href,
  replace,
  push,
  onPress,
  asChild,
  children,
  ...props
}: LinkProps<P>): ReactElement {
  const router = useRouter();
  const path = hrefPath(href as Href);
  const child = asChild ? onlyChild(children) : undefined;
  const press: Press = (event) => {
    child?.props.onPress?.(event);
    onPress?.(event);
    if (event.defaultPrevented) return;
    if (Platform.OS === "web") {
      if (opensElsewhere(event)) return;
      event.preventDefault();
    }
    const to = path as never;
    if (replace) router.replace(to);
    else if (push) router.push(to);
    else router.navigate(to);
  };
  // React Native for Web draws a view or text with `href` as an anchor.
  const link = {
    ...(Platform.OS === "web" ? { href: path } : null),
    onPress: press,
  };
  if (child) return cloneElement(child, { role: "link", ...link });
  return (
    <Text role="link" {...props} {...link}>
      {children}
    </Text>
  );
}

function onlyChild(children: ReactNode): ChildLink["children"] {
  if (typeof children === "object" && children && "props" in children) {
    return children as ChildLink["children"];
  }
  throw new RouteError(
    "<Link asChild> takes one element, such as a Pressable.",
  );
}

/** Goes to `href` in place of the screen that renders it. */
export function Redirect<const P extends PathHint>({
  href,
}: {
  href: ExistingRoute<P>;
}): null {
  const router = useRouter();
  const path = hrefPath(href as Href);
  const page = useContext(ServerPageContext);
  const focused = useIsFocused();
  if (page && focused) page.redirect = path;
  useFocusEffect(
    useCallback(() => {
      router.replace(path as never);
    }, [router, path]),
  );
  return null;
}
