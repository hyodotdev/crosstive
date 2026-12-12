import { useIsFocused } from "@react-navigation/native";
import type { ReactNode } from "react";
import { Platform } from "react-native";

/**
 * Tags for the `<head>` of the web page while its screen is in front, such as
 * `<meta name="description" content="…" />`. Nothing on iOS and Android. The
 * page's title is the screen's `title` option.
 */
export function Head({ children }: { children: ReactNode }): ReactNode {
  const focused = useIsFocused();
  return Platform.OS === "web" && focused ? children : null;
}
