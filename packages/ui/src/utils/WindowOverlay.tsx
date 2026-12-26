import type { ComponentType, ReactNode } from "react";

export interface WindowOverlayProps {
  /** Hides everything behind it from a screen reader. */
  modal?: boolean;
  children: ReactNode;
}

/**
 * Draws above native modals, where views of the app cannot. `null` where the
 * views of the app are above them already, as on Android and the web.
 */
export const WindowOverlay = null as ComponentType<WindowOverlayProps> | null;
