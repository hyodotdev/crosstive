import { createContext, useContext, type ReactNode } from "react";

import { light } from "../theme/colors";
import type { BaseTheme, Theme } from "../theme/types";

/** The light theme on a phone, for what is drawn outside any provider. */
const lightTheme: BaseTheme = {
  ...light,
  isPortrait: true,
  isMobile: true,
  isTablet: false,
  isDesktop: false,
};

// An app that adds colors to `Theme` gives them to `UIProvider`; here there
// are none to give.
export const defaultTheme = lightTheme as Theme;

const ThemeContext = createContext<Theme>(defaultTheme);

export interface ThemeProviderProps {
  theme: Theme;
  children: ReactNode;
}

/**
 * Gives one part of the app another theme. `UIProvider` gives the whole app its
 * theme, so an app needs this only for an exception.
 */
export function ThemeProvider({ theme, children }: ThemeProviderProps) {
  return <ThemeContext value={theme}>{children}</ThemeContext>;
}

/** The theme here: the nearest provider's, or the default light theme. */
export function useTheme(): Theme {
  return useContext(ThemeContext);
}
