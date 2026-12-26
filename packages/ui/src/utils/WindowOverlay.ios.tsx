import type { ComponentType, ReactElement } from "react";
import { Platform } from "react-native";

import type { WindowOverlayProps } from "./WindowOverlay";

type Screens = typeof import("react-native-screens");

/** `react-native-screens`, which an app without native modals may not have. */
function screens(): Screens | null {
  try {
    // Metro leaves out a package that is missing when it is required in a try.
    return require("react-native-screens") as Screens;
  } catch {
    return null;
  }
}

const FullWindowOverlay = Platform.isTV ? null : screens()?.FullWindowOverlay;

function IOSWindowOverlay({
  modal = false,
  children,
}: WindowOverlayProps): ReactElement | null {
  return FullWindowOverlay ? (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={modal}>
      {children}
    </FullWindowOverlay>
  ) : null;
}

/** See `WindowOverlay.tsx`. */
export const WindowOverlay: ComponentType<WindowOverlayProps> | null =
  FullWindowOverlay ? IOSWindowOverlay : null;
